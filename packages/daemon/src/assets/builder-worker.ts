import { parentPort, Worker } from 'node:worker_threads';
import os from 'node:os';
import type { AssetOutputWire } from '@gameslate/sdk';
import { errorText, loadQuickJs, type BuiltAsset } from '@gameslate/sdk/host';
import { renewingSandbox, threadSandbox, type AssetBuilder, type AssetJob } from './job.js';

/*
 * Builder threads: a job's assets built in parallel, each thread with its own sandbox over the
 * job's files (so a slow asset doesn't hold up the rest). A thread is the daemon's entry file
 * started with BUILDER_KIND in its workerData; it builds the asset ids it's sent and hands back the
 * outputs, the binaries transferred rather than copied. The job writes everything.
 */

const BUILDER_KIND = 'gameslate-asset-builder';
/* each builder keeps its own sandbox (up to 1 GB) and decoded textures: a few, not one per core */
const MAX_BUILDERS = 4;

interface BuilderData {
    kind: typeof BUILDER_KIND;
    job: AssetJob;
}

type Reply =
    | { type: 'built'; id: string; outputs: AssetOutputWire[]; binaries: Uint8Array[] }
    | { type: 'failed'; id: string; error: string }
    | { type: 'log'; line: string };

export function isAssetBuilderWorker(data: unknown): data is BuilderData {
    return typeof data === 'object' && data !== null && Reflect.get(data, 'kind') === BUILDER_KIND;
}

/** How many builder threads a job gets: cores to spare, at most MAX_BUILDERS. */
export function builderCount(): number {
    return Math.max(1, Math.min(MAX_BUILDERS, os.availableParallelism() - 2));
}

/* bytes that own their whole buffer, so they can be transferred */
const owned = (b: Uint8Array) =>
    b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b : b.slice();

/** The thread side: build each asset id sent, until the job closes the thread. */
export async function runAssetBuilderWorker(data: BuilderData): Promise<void> {
    const port = parentPort;
    if (!port) throw new Error('not in a worker');
    const post = (r: Reply, transfer: ArrayBuffer[] = []) => port.postMessage(r, transfer);
    const quickJs = await loadQuickJs();
    const sandbox = renewingSandbox(() =>
        threadSandbox(quickJs, data.job, line => post({ type: 'log', line })),
    );
    port.on('message', (id: unknown) => {
        if (typeof id !== 'string') return;
        try {
            const built = sandbox.build(data.job.gameId, id);
            const binaries = built.binaries.map(owned);
            const buffers = binaries.flatMap(b =>
                b.buffer instanceof ArrayBuffer ? [b.buffer] : [],
            );
            post({ type: 'built', id, outputs: built.outputs, binaries }, buffers);
        } catch (e) {
            post({ type: 'failed', id, error: errorText(e) });
        }
    });
    port.once('close', () => sandbox.close());
}

/* a builder thread's message, checked: it crosses a thread boundary */
function replyOf(m: unknown): Reply | null {
    if (typeof m !== 'object' || m === null || !('type' in m)) return null;
    if (m.type === 'log' && 'line' in m && typeof m.line === 'string')
        return { type: 'log', line: m.line };
    if (!('id' in m) || typeof m.id !== 'string') return null;
    if (m.type === 'failed' && 'error' in m && typeof m.error === 'string') {
        return { type: 'failed', id: m.id, error: m.error };
    }
    if (m.type === 'built' && 'outputs' in m && 'binaries' in m)
        return builtReply(m.id, m.outputs, m.binaries);
    return null;
}

const isOutputShaped = (o: unknown): o is AssetOutputWire =>
    typeof o === 'object' && o !== null && 'kind' in o && 'id' in o;

/* Outputs refer to binaries by index, so dropping a bad part would shift the rest: any bad part
 * makes the whole reply malformed. (The job's writer validates each output against the sdk.) */
function builtReply(id: string, outputs: unknown, binaries: unknown): Reply | null {
    if (!Array.isArray(outputs) || !outputs.every(isOutputShaped)) return null;
    if (!Array.isArray(binaries)) return null;
    if (!binaries.every((b): b is Uint8Array => b instanceof Uint8Array)) return null;
    return { type: 'built', id, outputs, binaries };
}

/** Starts a builder thread for `job` (in `entryFile`, the daemon's own entry). */
export function spawnBuilder(
    entryFile: string,
    job: AssetJob,
    log: (l: string) => void,
): AssetBuilder {
    const workerData: BuilderData = { kind: BUILDER_KIND, job };
    const worker = new Worker(entryFile, { workerData });
    const pending = new Map<
        string,
        { resolve: (b: BuiltAsset) => void; reject: (e: Error) => void }
    >();
    let dead: Error | null = null;
    const failAll = (e: Error) => {
        for (const p of pending.values()) p.reject(e);
        pending.clear();
    };
    /* posting to a stopped thread neither throws nor answers, so a dead builder must refuse */
    const die = (e: Error) => {
        dead ??= e;
        failAll(e);
    };
    worker.on('message', (m: unknown) => {
        const r = replyOf(m);
        if (!r) return failAll(new Error('a builder thread sent a malformed reply'));
        if (r.type === 'log') return log(r.line);
        const waiting = pending.get(r.id);
        pending.delete(r.id);
        if (r.type === 'built') waiting?.resolve({ outputs: r.outputs, binaries: r.binaries });
        else waiting?.reject(new Error(r.error));
    });
    worker.on('error', e => die(e instanceof Error ? e : new Error(String(e))));
    worker.on('exit', code => die(new Error(`a builder thread stopped (exit ${code})`)));
    return {
        build: id =>
            new Promise<BuiltAsset>((resolve, reject) => {
                if (dead) return reject(dead);
                pending.set(id, { resolve, reject });
                worker.postMessage(id);
            }),
        isAlive: () => dead === null,
        close: () => void worker.terminate(),
    };
}
