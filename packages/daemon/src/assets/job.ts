import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import {
    undeclaredPinCategories,
    type AssetDescriptor,
    type InputPick,
    type PinCategory,
} from '@gameslate/sdk';
import {
    AssetSandbox,
    errorText,
    InputSet,
    type BuiltAsset,
    type WasmFile,
} from '@gameslate/sdk/host';
import { AssetStamps, runKey } from './stamps.js';
import type { WebpEncoder } from './webp.js';
import { AssetWriter } from './writer.js';

/*
 * One extraction run (docs/plugin-architecture.md § Asset extraction): open the player's files,
 * ask the plugin's sandboxed asset code what it can build, build each asset (in turn, or across
 * builder threads) and store it.
 * A malformed asset fails on its own and the run carries on; cancelling stops between assets; the
 * index files are written at the end with whatever was built. An asset whose mesh links to an
 * atlas another asset builds is written once that atlas is (threads finish in any order). An asset an earlier run already
 * built from the same code and inputs is skipped (stamps.ts).
 */

export interface AssetJob {
    /** the core's version: part of each asset's stamp (the writer's encoders are core code) */
    coreVersion: string;
    pluginId: string;
    gameId: string;
    /** the plugin's asset code (assets.js), already checked against its manifest */
    code: string;
    /** the plugin's WebAssembly modules, already checked against its manifest */
    wasm?: readonly WasmFile[];
    inputs: readonly string[];
    /** the folder the player picked: inputs are named relative to it (`mods/x.o2r`) */
    inputRoot?: string;
    /** files the core adds from elsewhere, under the name the plugin sees */
    namedInputs?: ReadonlyArray<{ path: string; name: string }>;
    pick: InputPick;
    outDir: string;
    /** the game's pack's `catalogue.pinCategories` (absent: it declares none), which the
     * pins it extracts are checked against */
    pinCategories: readonly PinCategory[] | undefined;
}

export type JobEvent =
    | { kind: 'listed'; total: number; notes: string[] }
    /* a builder took it: several run at once across builder threads */
    | { kind: 'started'; id: string; label: string }
    | { kind: 'built'; id: string; label: string; done: number; total: number }
    | { kind: 'upToDate'; id: string; label: string; done: number; total: number }
    | { kind: 'failed'; id: string; label: string; error: string; done: number; total: number };

export interface JobResult {
    built: number;
    /** skipped: an earlier run built them from the same code and inputs */
    upToDate: number;
    failed: number;
    cancelled: boolean;
    /** a line per category the written map's pins name that the pack doesn't declare: written
     * anyway (the pins draw, with no toggle), reported for the plugin's author */
    undeclaredPinCategories: string[];
}

/** How a run ended. Any failed asset fails it: `extract-assets` exits 1, the cog says Failed. */
export function runOutcome(r: JobResult): 'done' | 'failed' | 'cancelled' {
    if (r.cancelled) return 'cancelled';
    return r.failed > 0 ? 'failed' : 'done';
}

/** Something that builds one asset (the job's own sandbox, or a builder thread). */
/** Builder threads: how many, and how to start one. */
export type Parallel = { count: number; spawn: () => AssetBuilder };

export interface AssetBuilder {
    build(id: string): Promise<BuiltAsset>;
    /* false once the builder can't build any more (its thread died); it then leaves the queue */
    isAlive(): boolean;
    close(): void;
}

type Hooks = {
    onEvent: (e: JobEvent) => void;
    isCancelled: () => boolean;
    log: (l: string) => void;
};

/** What a run writes to, and how it reports. */
interface Run {
    job: AssetJob;
    hooks: Hooks;
    writer: AssetWriter;
    stamps: AssetStamps;
    result: JobResult;
    total: number;
    /** built, waiting for an atlas another asset builds (store) */
    held: Held[];
    failedIds: string[];
}

interface Held {
    asset: AssetDescriptor;
    built: BuiltAsset;
    /** the atlases it was missing when it was held */
    atlases: string[];
}

function openSandbox(quickJs: QuickJSWASMModule, job: AssetJob, log: (l: string) => void) {
    const inputs = new InputSet(job.inputs, job.inputRoot, job.namedInputs);
    try {
        return {
            inputs,
            sandbox: new AssetSandbox(quickJs, {
                name: job.pluginId,
                code: job.code,
                wasm: job.wasm,
                inputs,
                log,
            }),
        };
    } catch (e) {
        inputs.close();
        throw e;
    }
}

/* builds stale assets off a shared queue until it's empty or the run is cancelled */
async function drain(run: Run, queue: AssetDescriptor[], builder: AssetBuilder): Promise<void> {
    for (let asset = queue.shift(); asset; asset = queue.shift()) {
        if (run.hooks.isCancelled()) {
            run.result.cancelled = true;
            return;
        }
        run.hooks.onEvent({ kind: 'started', id: asset.id, label: asset.label });
        try {
            const built = await builder.build(asset.id);
            if (store(run, asset, built)) storeHeld(run);
        } catch (e) {
            fail(run, asset, errorText(e));
        }
        if (!builder.isAlive()) return;
    }
}

/* Writes a built asset unless a mesh of it links to an atlas another asset hasn't written yet
 * (builder threads finish in any order); then it's held, and false. */
function store(run: Run, asset: AssetDescriptor, built: BuiltAsset): boolean {
    try {
        const atlases = run.writer.missingAtlases(built.outputs);
        if (atlases.length) {
            run.held.push({ asset, built, atlases });
            return false;
        }
        run.stamps.built(asset.id, run.writer.write(built.outputs, built.binaries));
    } catch (e) {
        fail(run, asset, errorText(e));
        return false;
    }
    run.result.built++;
    run.hooks.onEvent({ kind: 'built', ...asset, done: doneCount(run), total: run.total });
    return true;
}

/* after a write, the held assets whose atlases it may have been */
function storeHeld(run: Run): void {
    let stored = true;
    while (stored) {
        const held = run.held.splice(0);
        stored = held.map(h => store(run, h.asset, h.built)).some(Boolean);
    }
}

/* held assets whose atlas the run never wrote: its asset failed, or isn't listed, or the run was
 * cancelled first. Each fails, keeping its last good build listed, so every started asset ends. */
function failHeld(run: Run): void {
    const reasons = [
        ...(run.result.cancelled ? ['the run was cancelled first'] : []),
        ...(run.failedIds.length
            ? [`assets that failed this run: ${run.failedIds.join(', ')}`]
            : []),
    ];
    const why = reasons.length ? reasons.join('; ') : 'no asset of this run wrote it';
    for (const { asset, atlases } of run.held.splice(0))
        fail(run, asset, `${asset.id}: its atlas ${atlases.join(', ')} was never written (${why})`);
}

function fail(run: Run, asset: AssetDescriptor, error: string): void {
    run.result.failed++;
    run.failedIds.push(asset.id);
    run.writer.keep(run.stamps.indexOf(asset.id));
    run.stamps.failed(asset.id);
    run.hooks.onEvent({ kind: 'failed', ...asset, error, done: doneCount(run), total: run.total });
}

/* what's left when every builder died: failed, so the job ends instead of waiting forever */
function failRemaining(run: Run, queue: AssetDescriptor[]) {
    for (let asset = queue.shift(); asset; asset = queue.shift())
        fail(run, asset, 'no builder thread was left to build it');
}

const doneCount = (run: Run) => run.result.built + run.result.upToDate + run.result.failed;

/**
 * Runs a job: lists in the job's own sandbox, skips assets already up to date, and builds the
 * rest in that sandbox or, with `parallel`, across builder threads (each with its own sandbox).
 * Everything is written here, through one writer and one stamps file.
 */
export async function runAssetJob(
    quickJs: QuickJSWASMModule,
    job: AssetJob,
    hooks: Hooks,
    { webp = null, parallel }: { webp?: WebpEncoder | null; parallel?: Parallel } = {},
): Promise<JobResult> {
    const { inputs, sandbox } = openSandbox(quickJs, job, hooks.log);
    const builders: AssetBuilder[] = [];
    try {
        const { assets, notes } = sandbox.list(job.gameId, job.pick);
        hooks.onEvent({ kind: 'listed', total: assets.length, notes });
        const run: Run = {
            job,
            hooks,
            writer: new AssetWriter(job.outDir, job.gameId, webp),
            stamps: new AssetStamps(job.outDir, runKey(job)),
            result: {
                built: 0,
                upToDate: 0,
                failed: 0,
                cancelled: false,
                undeclaredPinCategories: [],
            },
            total: assets.length,
            held: [],
            failedIds: [],
        };
        const queue: AssetDescriptor[] = [];
        for (const asset of assets) {
            if (!run.stamps.isUpToDate(asset.id)) {
                queue.push(asset);
                continue;
            }
            run.result.upToDate++;
            run.writer.keep(run.stamps.indexOf(asset.id));
            run.writer.keepFiles(run.stamps.getFiles(asset.id));
            hooks.onEvent({ kind: 'upToDate', ...asset, done: doneCount(run), total: run.total });
        }
        const count = Math.min(parallel?.count ?? 1, queue.length);
        for (let i = 0; i < count; i++)
            builders.push(parallel ? parallel.spawn() : localBuilder(quickJs, job, hooks.log));
        if (queue.length) {
            await Promise.all(builders.map(b => drain(run, queue, b)));
            if (!run.result.cancelled) failRemaining(run, queue);
            failHeld(run);
        }
        /* without recorded entries (first run, or older stamps) a failed asset's earlier listing
         * isn't known, so the run adds to the earlier index rather than replacing it */
        const written = run.writer.finish({
            complete: !run.result.cancelled && run.stamps.knowIndex,
        });
        run.result.undeclaredPinCategories = undeclaredPinCategories(
            job.gameId,
            written.locations,
            job.pinCategories,
        );
        run.stamps.save();
        return run.result;
    } finally {
        for (const b of builders) b.close();
        sandbox.dispose();
        inputs.close();
    }
}

/**
 * A sandbox for building that's replaced once it switches itself off (out of memory, over its
 * budget), so the asset that broke a limit fails alone instead of every asset after it. On the
 * PC, one MM map over its memory limit took 79 others down with it.
 */
export function renewingSandbox(open: () => ReturnType<typeof openSandbox>) {
    let current = open();
    return {
        build(gameId: string, id: string) {
            try {
                return current.sandbox.build(gameId, id);
            } finally {
                if (current.sandbox.switchedOff) {
                    current.sandbox.dispose();
                    current.inputs.close();
                    current = open();
                }
            }
        },
        close() {
            current.sandbox.dispose();
            current.inputs.close();
        },
    };
}

/* a sandbox on this thread as a builder (one asset at a time) */
function localBuilder(
    quickJs: QuickJSWASMModule,
    job: AssetJob,
    log: (l: string) => void,
): AssetBuilder {
    const sandbox = renewingSandbox(() => openSandbox(quickJs, job, log));
    return {
        build: id => Promise.resolve().then(() => sandbox.build(job.gameId, id)),
        isAlive: () => true,
        close: () => sandbox.close(),
    };
}

/** A builder thread's own sandbox over the job's files (it runs in that thread). */
export function threadSandbox(quickJs: QuickJSWASMModule, job: AssetJob, log: (l: string) => void) {
    return openSandbox(quickJs, job, log);
}
