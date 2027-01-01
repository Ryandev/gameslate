import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { AssetDescriptor, InputPick } from '../index.js';
import { guard } from '../guard.js';
import { heldFailure, waitsForParts, type Held } from './asset-held.js';
import { AssetSandbox, type AssetInputs, type BuiltAsset } from './asset-sandbox-core.js';
import type { AssetStore } from './asset-store.js';
import type { ListsGap } from './asset-writer-files.js';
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
    /** the least time between two writes of the lists; none by default, so every part is listed as it
     * lands (the web demo never flushes); the daemon's build passes one (ASSETS-71) */
    listsGap?: ListsGap;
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

/* what is still held when nothing is left that could write its part fails, with why */
function failHeld(run: Run): void {
    const held = run.held.splice(0);
    const { result } = run;
    for (const h of held) {
        const reasons = result.failed.length
            ? [`assets that failed this run: ${result.failed.map(f => f.id).join(', ')}`]
            : [];
        result.failed.push({ id: h.asset.id, error: heldFailure(h, held, reasons) });
    }
}

/**
 * A run kept open, so a page can build the parts it needs when it needs them (DEMO-51): the sandbox
 * and the writer stay, so what one part read (a campaign's maps, say) is not read again for the
 * next, and the files of every part land in the one store, the indexes merged as each lands.
 */
export interface ExtractSession {
    /** what the plugin lists, in its own order */
    readonly assets: readonly AssetDescriptor[];
    readonly result: ExtractResult;
    /**
     * Builds `wanted`, in that order, skipping any built or failed before. A part held for an atlas
     * or floorplan another asset writes makes the parts that name no place build in the listed order,
     * one by one, until it is written or none is left (then it fails with why): only what a part
     * waits for is built beyond it, never another place. Never throws for an asset: it fails alone, as in a whole run.
     */
    build(wanted: readonly AssetDescriptor[]): void;
    /** the final, complete write of the indexes, as a whole run ends with */
    finish(): void;
    /** the sandbox and the inputs, closed */
    close(): void;
}

export function openExtraction(req: ExtractRequest): ExtractSession {
    const open = () =>
        new AssetSandbox(req.quickJs, {
            name: req.pluginId,
            code: req.code,
            wasm: req.wasm,
            inputs: req.inputs,
            log: req.log ?? (() => undefined),
        });
    let sandbox: AssetSandbox | null = null;
    let listed: { assets: AssetDescriptor[]; notes: string[] };
    try {
        sandbox = open();
        listed = sandbox.list(req.gameId, req.pick);
    } catch (e) {
        /* Rethrown: the caller gets the failure; what was opened is closed first */
        sandbox?.dispose();
        req.inputs.close();
        throw e;
    }
    const { assets, notes } = listed;
    const result: ExtractResult = { built: 0, failed: [], notes };
    let writer: AssetWriter | null = null;
    const run: Run = {
        /* made when first used: nothing recognised says nothing about what an earlier run built, and
         * the writer makes the store's folders, so a list that finds nothing makes none */
        get writer() {
            writer ??= new AssetWriter(req.store, req.gameId, req.encoders, req.listsGap);
            return writer;
        },
        result,
        held: [],
        onStored: req.onStored,
    };
    const tried = new Set<string>();
    /* what this session has been asked for and what it took on for a held part: its count's total */
    let asked = 0;
    let done = 0;

    function buildOne(asset: AssetDescriptor): void {
        tried.add(asset.id);
        try {
            const built = sandbox?.build(req.gameId, asset.id);
            guard(built, 'the extraction is closed');
            if (store(run, asset, built)) storeHeld(run);
        } catch (e) {
            /* Recovered: the failure is recorded in the result, and the next asset still builds. */
            result.failed.push({ id: asset.id, error: errorText(e) });
        } finally {
            if (sandbox?.switchedOff) {
                sandbox.dispose();
                sandbox = open();
            }
        }
        done += 1;
        req.onProgress?.(done, asked);
    }

    return {
        assets,
        result,
        build(wanted) {
            const fresh = wanted.filter(a => !tried.has(a.id));
            asked += fresh.length;
            if (fresh.length > 0 && done === 0) req.onProgress?.(0, asked);
            for (const asset of fresh) buildOne(asset);
            for (let next; run.held.length > 0;) {
                next = assets.find(a => !tried.has(a.id) && !a.locations?.length);
                if (!next) break;
                asked += 1;
                buildOne(next);
            }
            failHeld(run);
        },
        finish() {
            /* complete only when nothing failed: a failed asset must not drop what an earlier run
             * had (the job is stricter still: it also needs its stamps to know the earlier index) */
            run.writer.finish({ complete: result.failed.length === 0 });
        },
        close() {
            sandbox?.dispose();
            sandbox = null;
            req.inputs.close();
        },
    };
}

export function extractToStore(req: ExtractRequest): ExtractResult {
    const session = openExtraction(req);
    try {
        const { assets, result } = session;
        /* nothing recognised says nothing about what an earlier run built: not a complete run */
        if (assets.length === 0) return result;
        session.build(currentLocationFirst(assets, req.firstLocation));
        session.finish();
        return result;
    } finally {
        session.close();
    }
}
