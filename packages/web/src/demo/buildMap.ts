import type { DemoRoute } from './demoData.js';
import {
    MapJobReplySchema,
    type LevelRequest,
    type MapJobReply,
    type MapJobRequest,
} from './mapJob.js';

type Reply = Exclude<MapJobReply, { type: 'progress' | 'part' | 'error' }>;

/** The slice of a Worker this needs (a test passes its own). */
export interface JobWorker {
    onmessage: ((ev: MessageEvent<unknown>) => void) | null;
    onerror: ((ev: ErrorEvent) => void) | null;
    onmessageerror: ((ev: MessageEvent) => void) | null;
    postMessage(message: MapJobRequest | LevelRequest, transfer: Transferable[]): void;
    terminate(): void;
}

const TYPES: Record<string, string> = {
    json: 'application/json; charset=utf-8',
    svg: 'image/svg+xml',
    png: 'image/png',
    bin: 'application/octet-stream',
};

/** Longest the page waits for the Worker to open the plugin's asset code, and then for each place
 * (the daemon gives one asset ten minutes; a demo place is one level of a WAD). */
export const MAP_BUILD_LIMIT_MS = 180_000;

export interface BuildMapOptions {
    limitMs?: number;
    /** each asset through of what has been asked for so far, as the Worker reports it (DEMO-36,
     * DEMO-53) */
    onProgress?(done: number, total: number): void;
    /** the files one part has written, as the PC's answers, as it lands (MAP-52): its place can
     * be drawn before the place's asking ends */
    onPart?(routes: Record<string, DemoRoute>): void;
}

/** What one place's asking came to. */
export interface LevelResult {
    /** how many parts name the place: none means it has no map to build (not a failure) */
    matched: number;
    built: number;
    failed: Array<{ id: string; error: string }>;
}

/**
 * The plugin's asset code open in a Worker, building a place at a time (DEMO-51). A failure of the
 * Worker (it does not load, is silent past the limit, or replies out of shape) stops it for good:
 * the place being built and every later one reject with why. An asset that fails is not that: it
 * is in its place's `failed`, and the others go on (DEMO-55).
 */
export interface MapBuilder {
    /** one place at a time: the page's queue waits for each answer before the next */
    level(location: string): Promise<LevelResult>;
    close(): void;
}

export function openMapBuilder(
    worker: JobWorker,
    job: MapJobRequest,
    opts: BuildMapOptions = {},
): Promise<MapBuilder> {
    const limitMs = opts.limitMs ?? MAP_BUILD_LIMIT_MS;
    let stopped: Error | null = null;
    let waiting: { resolve: (r: Reply) => void; reject: (e: Error) => void } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = (e: Error): void => {
        clearTimeout(timer);
        if (stopped) return;
        stopped = e;
        worker.terminate();
        waiting?.reject(e);
        waiting = null;
    };
    /* a Worker that fails to load fires a plain Event with no message */
    worker.onerror = ev =>
        stop(new Error(`the map builder failed: ${ev.message || 'its script did not load'}`));
    worker.onmessageerror = () =>
        stop(new Error('the map builder sent a reply that could not be read'));
    worker.onmessage = ev => {
        const reply = MapJobReplySchema.safeParse(ev.data);
        if (!reply.success)
            return stop(new Error('the map builder sent a reply that is not its own'));
        if (reply.data.type === 'progress') {
            opts.onProgress?.(reply.data.done, reply.data.total);
            return;
        }
        if (reply.data.type === 'part') {
            opts.onPart?.(routesOf(job.gameId, reply.data.files));
            return;
        }
        if (reply.data.type === 'error') return stop(new Error(reply.data.message));
        clearTimeout(timer);
        const w = waiting;
        waiting = null;
        w?.resolve(reply.data);
    };
    /* what the Worker is asked, and its one answer */
    const ask = (message: MapJobRequest | LevelRequest, transfer: Transferable[]): Promise<Reply> =>
        new Promise((resolve, reject) => {
            if (stopped) return reject(stopped);
            waiting = { resolve, reject };
            timer = setTimeout(
                () =>
                    stop(new Error(`the map took longer than ${limitMs / 1000} s and was stopped`)),
                limitMs,
            );
            worker.postMessage(message, transfer);
        });
    const unasked = (): Error => {
        const e = new Error('the map builder sent a reply it was not asked');
        stop(e);
        return e;
    };
    return ask(job, [...job.inputs.map(i => i.bytes), job.quickJsWasm]).then(reply => {
        if (reply.type !== 'opened') throw unasked();
        return {
            level: async location => {
                const answer = await ask({ type: 'level', location }, []);
                if (answer.type !== 'level') throw unasked();
                const { matched, built, failed } = answer;
                return { matched, built, failed };
            },
            close: () => stop(new Error('the map builder was closed')),
        };
    });
}

function routesOf(
    gameId: string,
    files: ReadonlyArray<readonly [string, string | Uint8Array<ArrayBuffer>]>,
): Record<string, DemoRoute> {
    const routes: Record<string, DemoRoute> = {};
    for (const [file, body] of files) {
        const ext = file.slice(file.lastIndexOf('.') + 1);
        routes[`/local-assets/${gameId}/${file}`] = {
            status: 200,
            contentType: TYPES[ext] ?? 'application/octet-stream',
            body,
        };
    }
    return routes;
}
