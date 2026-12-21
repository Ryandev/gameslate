import type { DemoRoute } from './demoData.js';
import { MapJobReplySchema, type MapJobRequest } from './mapJob.js';

/** The slice of a Worker this needs (a test passes its own). */
export interface JobWorker {
    onmessage: ((ev: MessageEvent<unknown>) => void) | null;
    onerror: ((ev: ErrorEvent) => void) | null;
    onmessageerror: ((ev: MessageEvent) => void) | null;
    postMessage(message: MapJobRequest, transfer: Transferable[]): void;
    terminate(): void;
}

const TYPES: Record<string, string> = {
    json: 'application/json; charset=utf-8',
    svg: 'image/svg+xml',
    png: 'image/png',
    bin: 'application/octet-stream',
};

/** Longest the page waits for the plugin's asset code: past it the Worker is stopped (the
 * daemon gives one asset ten minutes; a demo map is one WAD). */
export const MAP_BUILD_LIMIT_MS = 180_000;

/**
 * Runs one extraction in a Worker and returns what it wrote as the PC's own answers
 * (`/local-assets/<game>/…`). A failure of the whole run, of any asset, a silent Worker and a
 * reply that isn't the Worker's shape are all errors: a map half built is not shown as built.
 */
export interface BuildMapOptions {
    limitMs?: number;
    /** each asset through of the run's total, as the Worker reports it (DEMO-36) */
    onProgress?(done: number, total: number): void;
    /** the files one part has written, as the PC's answers, as it lands (MAP-52): its place can
     * be drawn before the run ends */
    onPart?(routes: Record<string, DemoRoute>): void;
}

export function buildMap(
    worker: JobWorker,
    job: MapJobRequest,
    opts: BuildMapOptions = {},
): Promise<Record<string, DemoRoute>> {
    const limitMs = opts.limitMs ?? MAP_BUILD_LIMIT_MS;
    return new Promise((resolve, reject) => {
        const stop = (e: Error): void => {
            clearTimeout(timer);
            worker.terminate();
            reject(e);
        };
        const timer = setTimeout(
            () => stop(new Error(`the map took longer than ${limitMs / 1000} s and was stopped`)),
            limitMs,
        );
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
            const { files, failed, built } = reply.data;
            if (failed.length > 0 || built === 0) {
                const why =
                    failed.map(f => `${f.id}: ${f.error}`).join('; ') || 'nothing was built';
                return stop(new Error(`the map did not build: ${why}`));
            }
            clearTimeout(timer);
            worker.terminate();
            resolve(routesOf(job.gameId, files));
        };
        worker.postMessage(job, [...job.inputs.map(i => i.bytes), job.quickJsWasm]);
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
