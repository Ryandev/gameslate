import { BytesInputSet, extractToStore, MemoryAssetStore } from '@gameslate/sdk/assets-core';
import { encodePngStored } from './pngStored.js';
import { loadQuickJsInBrowser } from './quickJsBrowser.js';
import type { MapJobReply, MapJobRequest } from './mapJob.js';

/*
 * The extraction Worker: the plugin's asset code in the SDK's sandbox (the one the daemon runs,
 * node-free core) over the game's WAD, written to memory. Pictures are PNG (stored, not deflated);
 * WebP is not built in the demo, so an asset that asks for it fails alone, loudly.
 */

/* what the writer wrote as text; the rest are pictures and meshes */
const TEXT = /\.(json|svg)$/;

async function run(job: MapJobRequest): Promise<MapJobReply> {
    const store = new MemoryAssetStore();
    const result = extractToStore({
        quickJs: await loadQuickJsInBrowser(job.quickJsWasm),
        pluginId: job.pluginId,
        code: job.pluginCode,
        gameId: job.gameId,
        inputs: new BytesInputSet([{ name: job.wadName, bytes: new Uint8Array(job.wad) }]),
        pick: 'files',
        store,
        encoders: { png: encodePngStored, webp: null },
    });
    const files: Array<[string, string | Uint8Array<ArrayBuffer>]> = [];
    for (const [path, bytes] of store.entries()) {
        files.push([
            path,
            TEXT.test(path) ? new TextDecoder().decode(bytes) : new Uint8Array(bytes),
        ]);
    }
    return { type: 'done', files, built: result.built, failed: result.failed, notes: result.notes };
}

self.onmessage = (ev: MessageEvent<MapJobRequest>) => {
    run(ev.data).then(
        reply => self.postMessage(reply),
        (e: unknown) =>
            self.postMessage({
                type: 'error',
                message: e instanceof Error ? e.message : String(e),
            }),
    );
};
