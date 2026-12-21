import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { BytesInputSet, extractToStore, MemoryAssetStore } from '@gameslate/sdk/assets-core';
import { MapJobRequestSchema, type MapJobReply } from './mapJob.js';
import { encodePngStored } from './pngStored.js';

/*
 * The extraction the Worker runs: the plugin's asset code in the SDK's sandbox (the one the daemon
 * runs, node-free core) over the game's files, written to memory. Pictures are PNG (stored, not
 * deflated); WebP is not built in the demo, so an asset that asks for it fails alone, loudly. Kept
 * apart from the Worker's wiring (extractWorker.ts) so a test can run it.
 */

/* what the writer wrote as text; the rest are pictures and meshes */
const TEXT = /\.(json|svg)$/;

export interface JobDeps {
    loadQuickJs(wasm: ArrayBuffer): Promise<QuickJSWASMModule>;
    /** each asset through, as it happens (DEMO-36): the Worker posts it to the page */
    onProgress?: (done: number, total: number) => void;
    /** the files one part has just written, as it lands (MAP-52): the Worker posts them */
    onPart?: (files: Files) => void;
}

type Files = Array<[string, string | Uint8Array<ArrayBuffer>]>;

/* a file as the page is told it: text as text, the rest as bytes of its own */
function filesOf(store: MemoryAssetStore, paths: Iterable<string>): Files {
    const files: Files = [];
    for (const path of paths) {
        const bytes = store.entries().get(path);
        if (bytes === undefined) continue;
        files.push([
            path,
            TEXT.test(path) ? new TextDecoder().decode(bytes) : new Uint8Array(bytes),
        ]);
    }
    return files;
}

/**
 * Runs one job. The message is checked here: it comes from the page, but the Worker takes no
 * shape on trust. Anything that throws is an `error` reply, never a silent Worker.
 */
export async function runJob(
    raw: unknown,
    deps: JobDeps,
): Promise<Exclude<MapJobReply, { type: 'progress' | 'part' }>> {
    try {
        const job = MapJobRequestSchema.parse(raw);
        const store = new MemoryAssetStore();
        const result = extractToStore({
            quickJs: await deps.loadQuickJs(job.quickJsWasm),
            pluginId: job.pluginId,
            code: job.pluginCode,
            gameId: job.gameId,
            inputs: new BytesInputSet(
                job.inputs.map(i => ({ name: i.name, bytes: new Uint8Array(i.bytes) })),
            ),
            pick: 'files',
            store,
            encoders: { png: encodePngStored, webp: null },
            onProgress: deps.onProgress,
            firstLocation: job.firstLocation,
            onStored: deps.onPart && (paths => deps.onPart?.(filesOf(store, paths))),
        });
        return {
            type: 'done',
            files: filesOf(store, store.entries().keys()),
            built: result.built,
            failed: result.failed,
            notes: result.notes,
        } satisfies MapJobReply;
    } catch (e) {
        /* Recovered: the failure is returned to the page as an error reply, and the worker stays up. */
        return {
            type: 'error',
            message: e instanceof Error ? e.message : String(e),
        } satisfies MapJobReply;
    }
}
