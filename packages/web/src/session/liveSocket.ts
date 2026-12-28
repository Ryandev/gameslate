import { ServerWsMessageSchema, type ServerWsMessage } from '@gameslate/sdk';
import { CONSENT_MESSAGE_TYPE, ConsentStateSchema, type ConsentState } from './consent-messages.js';
import type { ConnCursor, LiveSink } from './liveMessages.js';
import { handleServerMessage, INITIAL_BACKOFF_MS } from './liveMessages.js';
import { createRejectTracker, typeOf } from './liveRejects.js';

const MAX_BACKOFF_MS = 8000;
const BACKOFF_GROWTH = 1.6;
const RECONNECT_JITTER_MS = 400;
const WATCHDOG_INTERVAL_MS = 2000;
/** The daemon heartbeats every couple of seconds; this much silence means a dead socket. */
const SILENCE_LIMIT_MS = 5500;

/**
 * What the page needs of the line to the daemon: a WebSocket is one (wrapped below), and so is an
 * in-page source (the browser demo's engine reader). A plain interface of what the page uses, so
 * an in-page source is not held to WebSocket's handler signatures. A transport reports its own
 * close through `onclose` (`close()` ends it); one that goes quiet is closed by the silence
 * watchdog.
 */
export interface LiveTransport {
    readonly readyState: number;
    send(data: string): void;
    close(): void;
    onopen: (() => void) | null;
    onclose: (() => void) | null;
    onmessage: ((ev: { data: unknown }) => void) | null;
}

/** Opens one transport; called again on every reconnect. */
export type LiveTransportFactory = () => LiveTransport;

/** The `readyState` of an open transport (the same number as `WebSocket.OPEN`). */
export const TRANSPORT_OPEN = 1;
/** The `readyState` of a transport still opening (the same number as `WebSocket.CONNECTING`). */
const TRANSPORT_CONNECTING = 0;
/** A connecting attempt older than this is taken for stuck by a wake. */
const STUCK_CONNECT_MS = 5000;

export interface LiveSocketOptions {
    sink: Omit<LiveSink, 'send'>;
    /** Opens the line to the daemon; the default is the page's own `/ws`. */
    transport?: LiveTransportFactory;
    /** Called with each new socket (and null on dispose) so callers can send on it. */
    onSocket: (ws: LiveTransport | null) => void;
    /** The connection dropped. */
    onDisconnected: () => void;
    /** The daemon sent messages this page can't take: it's older than the PC's GameSlate. */
    onIncompatible: () => void;
    /** The daemon's first-time read prompt, as it stands now (SETTINGS-107). */
    onConsent?: (state: ConsentState) => void;
    /** The page woke, or its link came back after it dropped: the PC may serve another web app
     * now (SHELL-62, 63). Absent on the demo page, which has no PC (SHELL-68). */
    onAppMayHaveChanged?: () => void;
    /** Where a rejected message is logged (default: `debug('gameslate:live')`). */
    log?: (...args: unknown[]) => void;
}

function socketUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
}

/** The daemon's own line: a WebSocket to the page's `/ws`, seen through the plain interface. */
export function webSocketTransport(url: string = socketUrl()): LiveTransport {
    const socket = new WebSocket(url);
    const line: LiveTransport = {
        get readyState() {
            return socket.readyState;
        },
        send: data => socket.send(data),
        close: () => socket.close(),
        onopen: null,
        onclose: null,
        onmessage: null,
    };
    socket.onopen = () => line.onopen?.();
    socket.onclose = () => line.onclose?.();
    socket.onmessage = ev => line.onmessage?.({ data: ev.data });
    return line;
}

/** Tells the page the link dropped, and that it opened again after dropping (an install restarts
 * the PC's GameSlate: SHELL-63); a page's first opening is not a return. */
function linkEvents(opts: Pick<LiveSocketOptions, 'onDisconnected' | 'onAppMayHaveChanged'>) {
    let everOpened = false;
    let dropped = false;
    return {
        opened: (): void => {
            if (dropped) opts.onAppMayHaveChanged?.();
            dropped = false;
            everOpened = true;
        },
        closed: (): void => {
            dropped = everOpened;
            opts.onDisconnected();
        },
    };
}

type Parsed =
    | { ok: true; message: ServerWsMessage }
    | { ok: 'consent'; state: ConsentState }
    | { ok: false; type: string | null; path: string };

function parseMessage(data: unknown): Parsed {
    let raw: unknown;
    try {
        raw = JSON.parse(String(data));
    } catch {
        /* Recovered: text that isn't JSON is reported as a bad message with its path, and the socket carries on. */
        return { ok: false, type: null, path: 'not JSON' };
    }
    /* the first-time prompt's own protocol: not the sdk's, so it is read apart and never counted as
     * a message this page can't take */
    if (typeOf(raw) === CONSENT_MESSAGE_TYPE) {
        const consent = ConsentStateSchema.safeParse(raw);
        if (consent.success) return { ok: 'consent', state: consent.data };
        return {
            ok: false,
            type: CONSENT_MESSAGE_TYPE,
            path: consent.error.issues[0]?.path.join('.') || '(root)',
        };
    }
    const parsed = ServerWsMessageSchema.safeParse(raw);
    if (parsed.success) return { ok: true, message: parsed.data };
    return {
        ok: false,
        type: typeOf(raw),
        path: parsed.error.issues[0]?.path.join('.') || '(root)',
    };
}

/**
 * Keeps a WebSocket to the daemon open (the daemon welcomes it with the whole state): reconnects
 * with backoff, drops a silent socket, and retries at once when the page wakes or the network
 * comes back. Returns a function that closes it for good.
 */
export function openLiveSocket(opts: LiveSocketOptions): () => void {
    const cursor: ConnCursor = {
        sessionId: '',
        lastSeq: 0,
        backoffMs: INITIAL_BACKOFF_MS,
        resyncAsked: false,
    };
    const rejects = createRejectTracker(opts.onIncompatible, opts.log);
    let ws: LiveTransport | null = null;
    let disposed = false;
    let reconnectTimer: number | null = null;
    let lastMessageAt = Date.now();
    let connectingSince = 0;
    const link = linkEvents(opts);
    const sink: LiveSink = { ...opts.sink, send: payload => ws?.send(JSON.stringify(payload)) };

    /* once per transport: its own `onclose` and the watchdog may both report it */
    const closed = (socket: LiveTransport): void => {
        if (disposed || ws !== socket) return;
        ws = null;
        link.closed();
        const delay = Math.min(
            MAX_BACKOFF_MS,
            cursor.backoffMs + Math.random() * RECONNECT_JITTER_MS,
        );
        cursor.backoffMs = Math.min(MAX_BACKOFF_MS, cursor.backoffMs * BACKOFF_GROWTH);
        reconnectTimer = window.setTimeout(connect, delay);
    };
    const open = opts.transport ?? (() => webSocketTransport());

    const connect = (): void => {
        if (disposed) return;
        opts.sink.setConnStatus('connecting');
        const socket = open();
        ws = socket;
        connectingSince = Date.now();
        /* an in-page transport that is open when made never fires `onopen` */
        lastMessageAt = Date.now();
        opts.onSocket(socket);
        socket.onopen = () => {
            lastMessageAt = Date.now();
            link.opened();
        };
        socket.onmessage = ev => {
            lastMessageAt = Date.now();
            const parsed = parseMessage(ev.data);
            if (parsed.ok === true) handleServerMessage(parsed.message, cursor, sink);
            else if (parsed.ok === 'consent') opts.onConsent?.(parsed.state);
            else rejects.reject(parsed.type, parsed.path);
        };
        socket.onclose = () => closed(socket);
    };

    connect();
    const watchdogTimer = window.setInterval(() => {
        if (ws?.readyState === TRANSPORT_OPEN && Date.now() - lastMessageAt > SILENCE_LIMIT_MS) {
            const silent = ws;
            silent.close();
            /* a transport that never says it closed (an in-page source) would never reconnect */
            closed(silent);
        }
    }, WATCHDOG_INTERVAL_MS);
    const onWake = (): void => {
        /* back from the background, with its link open or not, a page may be an old app (SHELL-62) */
        if (document.visibilityState === 'visible') opts.onAppMayHaveChanged?.();
        if (document.visibilityState !== 'visible' || ws?.readyState === TRANSPORT_OPEN) return;
        /* a wake fires `visibilitychange` and `online` together: a second socket would be left
         * open beside the first, and both count against the daemon's limits (NETWORK-21). An
         * attempt that has hung for a while is rescued: it is closed and made again. */
        if (ws?.readyState === TRANSPORT_CONNECTING) {
            if (Date.now() - connectingSince < STUCK_CONNECT_MS) return;
            const stuck = ws;
            ws = null;
            stuck.close();
        }
        if (reconnectTimer) clearTimeout(reconnectTimer);
        connect();
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('online', onWake);

    return () => {
        disposed = true;
        opts.onSocket(null);
        if (reconnectTimer) clearTimeout(reconnectTimer);
        clearInterval(watchdogTimer);
        document.removeEventListener('visibilitychange', onWake);
        window.removeEventListener('online', onWake);
        ws?.close();
    };
}
