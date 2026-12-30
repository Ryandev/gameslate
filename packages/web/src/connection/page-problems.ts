import { PageProblemBodySchema, type MapNotDrawn, type PageProblemBody } from '@mabelguide/sdk';

/*
 * The page's own failures, sent to the PC as numbers only (docs/specs/reports.md, REPORTS-18):
 * the kind, the file name of the app's own script and a line and column in it. Never the
 * message or the page's address. The PC names the position through the web build's map.
 */

/* a script of this app: /assets/<name>.js on the page's own origin */
const ASSET_PATH = /^\/assets\/([A-Za-z0-9_-]{1,80}\.js)$/;
/* a frame's location at the end of a stack line: Chrome's `at f (url:l:c)` or `at url:l:c`,
 * WebKit's and Gecko's `f@url:l:c` */
const FRAME_TAIL = /(?:^|[\s(@])([a-z][a-z0-9+.-]*:\/\/\S+?):(\d+):(\d+)\)?$/i;
/* page problems sent in one page's life: a render loop failing every frame sends a few */
const MAX_SENT = 20;

/** The app's script name for a URL on the page's own origin, else undefined. */
export function ownScript(url: string, origin: string): string | undefined {
    try {
        const u = new URL(url);
        if (u.origin !== origin) return undefined;
        return ASSET_PATH.exec(u.pathname)?.[1];
    } catch {
        /* Recovered: a URL that doesn't parse is not one of ours, so there is no asset path. */
        return undefined;
    }
}

function body(
    kind: 'uncaught-error' | 'unhandled-rejection',
    script: string | undefined,
    line: number,
    column: number,
): PageProblemBody {
    const parsed = PageProblemBodySchema.safeParse({ kind, script, at: { line, column } });
    return parsed.success && script !== undefined ? parsed.data : { kind };
}

/** An uncaught error: its position is the event's own record of the throw. */
export function uncaughtErrorBody(
    event: { filename: string; lineno: number; colno: number },
    origin: string,
): PageProblemBody {
    return body('uncaught-error', ownScript(event.filename, origin), event.lineno, event.colno);
}

/**
 * An unhandled rejection: the first frame of its Error's stack after the header line (the exact
 * `name: message` V8 writes first), so a message can't forge a frame; none for a reason that
 * isn't an Error.
 */
export function rejectionBody(reason: unknown, origin: string): PageProblemBody {
    if (!(reason instanceof Error) || typeof reason.stack !== 'string')
        return { kind: 'unhandled-rejection' };
    const header = Error.prototype.toString.call(reason);
    const frames = reason.stack.startsWith(header)
        ? reason.stack.slice(header.length)
        : /* WebKit and Gecko write no header; a stack that holds the message anyway is refused */
          reason.stack.includes(reason.message) && reason.message !== ''
          ? ''
          : reason.stack;
    const first = frames.split('\n').find(l => l.trim() !== '') ?? '';
    const m = FRAME_TAIL.exec(first.trim());
    if (!m) return { kind: 'unhandled-rejection' };
    return body('unhandled-rejection', ownScript(m[1] ?? '', origin), Number(m[2]), Number(m[3]));
}

/** Sends the page's failures to the PC, each distinct one once; the result stops it. Started only
 * for a page the PC lets in: an unpaired page may not ask that route (PAIRING-72). */
export function reportPageProblems(
    target: Pick<Window, 'addEventListener' | 'removeEventListener'>,
    origin: string,
    send: (body: PageProblemBody) => void,
): () => void {
    const sent = new Set<string>();
    const once = (b: PageProblemBody) => {
        const key = JSON.stringify(b);
        if (sent.has(key) || sent.size >= MAX_SENT) return;
        sent.add(key);
        send(b);
    };
    const onError = (e: Event) => {
        if (e instanceof ErrorEvent) once(uncaughtErrorBody(e, origin));
    };
    const onRejection = (e: Event) => {
        if (e instanceof PromiseRejectionEvent) once(rejectionBody(e.reason, origin));
    };
    target.addEventListener('error', onError);
    target.addEventListener('unhandledrejection', onRejection);
    return () => {
        target.removeEventListener('error', onError);
        target.removeEventListener('unhandledrejection', onRejection);
    };
}

/** POSTs one to the PC; a failure to is dropped (the page is already failing). */
export function postPageProblem(b: PageProblemBody): void {
    /* dropped on purpose: its own catch below says why */
    void fetch('/api/problems/page', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(b),
    }).catch(() => undefined);
}

const mapFaultsSent = new Set<MapNotDrawn>();

/** Tells the PC what the device refused when the Map couldn't be drawn (REPORTS-56): one word of
 * the core's own, once each in a page's life. */
export function postMapNotDrawn(
    reason: MapNotDrawn,
    send: (b: PageProblemBody) => void = postPageProblem,
): void {
    if (mapFaultsSent.has(reason)) return;
    mapFaultsSent.add(reason);
    send({ kind: 'map-not-drawn', reason });
}
