import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { AssetDescriptor, InputPick } from '../index.js';
import { heldFailure, waitsForParts, type Held } from './asset-held.js';
import { AssetSandbox, type AssetInputs, type BuiltAsset } from './asset-sandbox-core.js';
import type { AssetStore } from './asset-store.js';
import { currentLocationFirst } from './asset-order.js';
import { ASSETS_MANIFEST, AssetWriter, MANIFEST, type ImageEncoders } from './asset-writer.js';
import { errorText } from './quickjs-guest-core.js';
import type { WasmFile } from './wasm-core.js';

/*
 * A whole extraction with no disk and no threads (the browser demo's, DEMO-07): the plugin's
 * asset code in its sandbox over inputs held as bytes, each asset built in turn and written by the
 * same writer the daemon's job uses, into any store. It holds an asset for an atlas or floorplan
 * another asset writes (held.ts, as the job does), renews a sandbox that switched itself off so
 * the asset that broke a limit fails alone, passes the plugin's WebAssembly (refused once, by the
 * sandbox, where no watchdog is registered), and, like the job, says nothing of an earlier run
 * when nothing was recognised. The daemon's job (job.ts) adds what a long run on a PC needs and
 * a demo doesn't: stamps, builder threads, cancelling, up-to-date skipping.
 */

export interface ExtractRequest {
    quickJs: QuickJSWASMModule;
    pluginId: string;
    /** the plugin's asset code (assets.js), already checked against its manifest */
    code: string;
    /** the plugin's WebAssembly its asset code calls, as the job passes it */
    wasm?: readonly WasmFile[];
    gameId: string;
    /** closed at the end; the same inputs serve a renewed sandbox */
    inputs: AssetInputs;
    pick: InputPick;
    store: AssetStore;
    encoders: ImageEncoders;
    log?: (line: string) => void;
    /** how many of the run's assets are through (built or failed) of how many it found: called
     * once the list is known (0 of them) and after each asset, as the daemon's job reports it */
    onProgress?: (done: number, total: number) => void;
    /** the place the player is in now: its part is built first (MAP-51), as the job's is */
    firstLocation?: string | null;
    /** the files (relative to the game's folder, the two index files among them) one part has just
     * written, as it lands, so a page can draw its place before the run ends (MAP-52, DEMO-36) */
    onStored?: (files: readonly string[]) => void;
}

export interface ExtractResult {
    built: number;
    /** an asset that failed, with why: the run carries on, as the job does */
    failed: Array<{ id: string; error: string }>;
    notes: string[];
}

interface Run {
    writer: AssetWriter;
    result: ExtractResult;
    held: Held[];
    onStored?: (files: readonly string[]) => void;
}

/* writes `built` unless it waits for a part another asset writes (then it is held, and false) */
function store(run: Run, asset: AssetDescriptor, built: BuiltAsset): boolean {
    let files: string[];
    try {
        const waitsFor = waitsForParts(run.writer, built);
        if (waitsFor.length) {
            run.held.push({ asset, built, waitsFor });
            return false;
        }
        files = run.writer.write(built.outputs, built.binaries).files;
    } catch (e) {
        /* Recovered: one asset failing is recorded in the result, and the rest still build. */
        run.result.failed.push({ id: asset.id, error: errorText(e) });
        return false;
    }
    run.result.built += 1;
    /* outside the try: a listener's fault is not a failed asset */
    run.onStored?.([...new Set([...files, MANIFEST, ASSETS_MANIFEST])].sort());
    return true;
}

/* after a write, the held assets whose part it may have been */
function storeHeld(run: Run): void {
    let stored = true;
    while (stored) {
        const held = run.held.splice(0);
        stored = held.map(h => store(run, h.asset, h.built)).some(Boolean);
    }
}

export function extractToStore(req: ExtractRequest): ExtractResult {
    const open = () =>
        new AssetSandbox(req.quickJs, {
            name: req.pluginId,
            code: req.code,
            wasm: req.wasm,
            inputs: req.inputs,
            log: req.log ?? (() => undefined),
        });
    let sandbox: AssetSandbox | null = null;
    try {
        sandbox = open();
        const { assets, notes } = sandbox.list(req.gameId, req.pick);
        const result: ExtractResult = { built: 0, failed: [], notes };
        /* nothing recognised says nothing about what an earlier run built: not a complete run */
        if (assets.length === 0) return result;
        const run: Run = {
            writer: new AssetWriter(req.store, req.gameId, req.encoders),
            result,
            held: [],
            onStored: req.onStored,
        };
        let done = 0;
        req.onProgress?.(done, assets.length);
        for (const asset of currentLocationFirst(assets, req.firstLocation)) {
            try {
                const built = sandbox.build(req.gameId, asset.id);
                if (store(run, asset, built)) storeHeld(run);
            } catch (e) {
                /* Recovered: the failure is recorded in the result, and the next asset still builds. */
                result.failed.push({ id: asset.id, error: errorText(e) });
            } finally {
                if (sandbox.switchedOff) {
                    sandbox.dispose();
                    sandbox = open();
                }
            }
            done += 1;
            req.onProgress?.(done, assets.length);
        }
        const held = run.held.splice(0);
        for (const h of held) {
            const reasons = result.failed.length
                ? [`assets that failed this run: ${result.failed.map(f => f.id).join(', ')}`]
                : [];
            result.failed.push({ id: h.asset.id, error: heldFailure(h, held, reasons) });
        }
        /* complete only when nothing failed: a failed asset must not drop what an earlier run had
         * (the job is stricter still: it also needs its stamps to know the earlier index) */
        run.writer.finish({ complete: result.failed.length === 0 });
        return result;
    } finally {
        sandbox?.dispose();
        req.inputs.close();
    }
}
