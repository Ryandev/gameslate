import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import {
    buildsPlace,
    BytesInputSet,
    MemoryAssetStore,
    openExtraction,
    type ExtractSession,
} from '@mabelguide/sdk/assets-core';
import { guard } from '@mabelguide/sdk';
import { LevelRequestSchema, MapJobRequestSchema, type MapJobReply } from './mapJob.js';
import { encodePngStored } from './pngStored.js';

/*
 * The extraction the Worker runs: the plugin's asset code in the SDK's sandbox (the one the daemon
 * runs, node-free core) over the game's files, written to memory. The sandbox stays open for the
 * visit and builds the parts of a place when the page asks for it (DEMO-51), not all of them at
 * once. Pictures are PNG (stored, not deflated); WebP is not built in the demo, so an asset that
 * asks for it fails alone, loudly. Kept apart from the Worker's wiring (extractWorker.ts) so a
 * test can run it.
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
type Reply = Exclude<MapJobReply, { type: 'progress' | 'part' }>;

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
 * The Worker's one session: `open` once with the job's files, then `level` for each place asked
 * for. A message is checked here: it comes from the page, but the Worker takes no shape on trust.
 * Anything that throws is an `error` reply, never a silent Worker.
 */
export function createRunner(deps: JobDeps): (raw: unknown) => Promise<Reply> {
    let session: ExtractSession | null = null;

    async function open(raw: unknown): Promise<Reply> {
        guard(session === null, 'the map builder is already open');
        const job = MapJobRequestSchema.parse(raw);
        const store = new MemoryAssetStore();
        session = openExtraction({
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
            onStored: deps.onPart && (paths => deps.onPart?.(filesOf(store, paths))),
        });
        return { type: 'opened', notes: session.result.notes };
    }

    function level(raw: unknown): Reply {
        const { location } = LevelRequestSchema.parse(raw);
        guard(session, 'the map builder is not open');
        const { assets, result } = session;
        const own = assets.filter(part => buildsPlace(part, location));
        /* none is the place's, in a plugin that names no places: nothing says which, so all, once */
        const unsaid = own.length === 0 && !assets.some(part => part.locations?.length);
        const wanted = unsaid ? assets : own;
        const before = { built: result.built, failed: result.failed.length };
        session.build(wanted);
        return {
            type: 'level',
            location,
            matched: wanted.length,
            built: result.built - before.built,
            failed: result.failed.slice(before.failed),
        };
    }

    return async raw => {
        try {
            const isLevel = typeof raw === 'object' && raw !== null && 'type' in raw;
            return isLevel ? level(raw) : await open(raw);
        } catch (e) {
            /* Recovered: the failure is returned to the page as an error reply, and the worker stays up. */
            return {
                type: 'error',
                message: e instanceof Error ? e.message : String(e),
            } satisfies MapJobReply;
        }
    };
}
