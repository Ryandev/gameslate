import fs from 'node:fs';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import {
    floorplanFile,
    undeclaredPinCategories,
    type AssetDescriptor,
    type DeclaredPinCategories,
    type InputPick,
    type LocalManifest,
} from '@gameslate/sdk';
import {
    AssetSandbox,
    errorText,
    InputSet,
    type BuiltAsset,
    type WasmFile,
} from '@gameslate/sdk/host';
import { recordRun, type AssetCode } from './build-record.js';
import { listedNavs, unjoinedNavs } from './nav-check.js';
import { AssetStamps, runKey } from './stamps.js';
import type { WebpEncoder } from './webp.js';
import { ASSETS_MANIFEST, AssetWriter, MANIFEST } from './writer.js';

/*
 * One extraction run (docs/plugin-architecture.md § Asset extraction): open the player's files,
 * ask the plugin's sandboxed asset code what it can build, build each asset (in turn, or across
 * builder threads) and store it.
 * A malformed asset fails on its own and the run carries on; cancelling stops between assets; the
 * index files are written at the end with whatever was built. An asset whose mesh links to an
 * atlas another asset builds, or whose map layer draws a floorplan another asset builds (MAP-21),
 * is written once that one is (threads finish in any order). An asset an earlier run already
 * built from the same code and inputs is skipped (stamps.ts).
 */

export interface AssetJob {
    /** the core's version: part of each asset's stamp (the writer's encoders are core code) */
    coreVersion: string;
    pluginId: string;
    gameId: string;
    /** the plugin's asset code (assets.js), already checked against its manifest */
    code: string;
    /** that code's plugin and pinned hash, recorded as what built the maps (SETTINGS-46) */
    assetCode: AssetCode;
    /** the plugin's WebAssembly modules, already checked against its manifest */
    wasm?: readonly WasmFile[];
    inputs: readonly string[];
    /** the folder the player picked: inputs are named relative to it (`mods/x.o2r`) */
    inputRoot?: string;
    /** each folder the inputs were listed from, and where it really led when checked: the
     * worker refuses a file whose folder leads elsewhere by then (SETTINGS-42) */
    checkedDirs?: Readonly<Record<string, string>>;
    /** files the core adds from elsewhere, under the name the plugin sees */
    namedInputs?: ReadonlyArray<{ path: string; name: string }>;
    pick: InputPick;
    /** a source that builds only some of the game's assets: the run never drops earlier ones */
    partial?: boolean;
    outDir: string;
    /** the pin categories the game's pack declares, which the pins it extracts are checked
     * against */
    pinCategories: DeclaredPinCategories;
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
     * anyway (the pins draw, with no toggle), reported for the plugin's author. `current`: in
     * maps this plugin's asset code built (this run, or kept as up to date); `earlier build`: in
     * maps an earlier build left (kept after a failure, or by a run without stamps), which a
     * rebuild replaces */
    undeclaredPinCategories: Array<{ from: 'current' | 'earlier build'; line: string }>;
}

/** How a run ended. Any failed asset fails it: `extract-assets` exits 1, the cog says Failed.
 * Undeclared pin categories don't: they set only `extract-assets`' exit code (exitCodeOf). */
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
    /** built, waiting for an atlas or a floorplan another asset builds (store) */
    held: Held[];
    failedIds: string[];
    /** assets written this run (the others counted were up to date) */
    builtIds: Set<string>;
    /** locations this plugin's asset code built: written this run, or kept as up to date */
    current: Set<string>;
}

/** What a held asset waits for: an atlas by its image's id, a floorplan by its file. */
interface Part {
    kind: 'atlas' | 'floorplan';
    name: string;
}

interface Held {
    asset: AssetDescriptor;
    built: BuiltAsset;
    /** what it was missing when it was held */
    waitsFor: Part[];
}

/* whether a held asset's own outputs would build the part */
const builds = (h: Held, part: Part) =>
    h.built.outputs.some(o =>
        part.kind === 'atlas'
            ? o.kind === 'image' && o.id === part.name
            : o.kind === 'floorplan' && floorplanFile(o.id) === part.name,
    );

function openSandbox(quickJs: QuickJSWASMModule, job: AssetJob, log: (l: string) => void) {
    const inputs = new InputSet(job.inputs, job.inputRoot, job.namedInputs, job.checkedDirs);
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

/* Writes a built asset unless a mesh of it links to an atlas, or a layer of it draws a floorplan,
 * another asset hasn't written yet (builder threads finish in any order); then it's held, and
 * false. */
function store(run: Run, asset: AssetDescriptor, built: BuiltAsset): boolean {
    try {
        const waitsFor: Part[] = [
            ...run.writer
                .missingAtlases(built.outputs)
                .map(name => ({ kind: 'atlas' as const, name })),
            ...run.writer
                .missingFloorplans(built.outputs)
                .map(name => ({ kind: 'floorplan' as const, name })),
        ];
        if (waitsFor.length) {
            run.held.push({ asset, built, waitsFor });
            return false;
        }
        const written = run.writer.write(built.outputs, built.binaries);
        run.stamps.built(asset.id, written);
        for (const id of written.index.locations) run.current.add(id);
    } catch (e) {
        fail(run, asset, errorText(e));
        return false;
    }
    run.result.built++;
    run.builtIds.add(asset.id);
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

/* Held assets whose atlas or floorplan the run never wrote: its asset failed, or isn't listed, or
 * waits itself (two assets each drawing the other's floorplan), or the run was cancelled first.
 * Each fails, keeping its last good build listed, so every started asset ends. */
function failHeld(run: Run): void {
    const reasons = [
        ...(run.result.cancelled ? ['the run was cancelled first'] : []),
        ...(run.failedIds.length
            ? [`assets that failed this run: ${run.failedIds.join(', ')}`]
            : []),
    ];
    const held = run.held.splice(0);
    for (const { asset, waitsFor } of held) {
        const waiting = held
            .filter(h => h.asset.id !== asset.id && waitsFor.some(part => builds(h, part)))
            .map(h => h.asset.id);
        const all = [
            ...reasons,
            ...(waiting.length ? [`built by ${waiting.join(', ')}, which waits too`] : []),
        ];
        const why = all.length ? all.join('; ') : 'no asset of this run wrote it';
        const parts = waitsFor.map(p => `its ${p.kind} ${p.name}`).join(' and ');
        const verb = waitsFor.length > 1 ? 'were' : 'was';
        fail(run, asset, `${asset.id}: ${parts} ${verb} never written (${why})`);
    }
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

/* A place whose floors' walk graphs don't meet fails the asset that wrote each bad floor (it then
 * rebuilds next run), so the cog says which floor; one no listed asset owns fails on its own. */
function failUnjoinedNavs(run: Run, assets: readonly AssetDescriptor[], written: LocalManifest) {
    const owns = (a: AssetDescriptor, layer: string) =>
        run.stamps.indexOf(a.id).entries.some(e => e.list === 'navs' && e.id === layer);
    for (const bad of unjoinedNavs(run.job.outDir, written, listedNavs(run.job.outDir))) {
        const error = `the walk data for floor "${bad.layer}" of ${bad.location} leads nowhere: ${bad.problems.join('; ')}`;
        const owner = assets.find(a => owns(a, bad.layer));
        if (owner && !run.failedIds.includes(owner.id)) {
            if (run.builtIds.has(owner.id)) run.result.built--;
            else run.result.upToDate--;
            fail(run, owner, error);
            continue;
        }
        run.result.failed++;
        const id = owner?.id ?? `navs/${bad.layer}`;
        const label = owner?.label ?? `Walk data of ${bad.layer}`;
        run.hooks.onEvent({
            kind: 'failed',
            id,
            label,
            error,
            done: doneCount(run),
            total: run.total,
        });
    }
}

/* Undeclared categories in the written map, told apart by who built the pins: this plugin's
 * asset code points at its pack's catalogue; an earlier build's maps only need rebuilding. */
function pinCategoryReport(run: Run, written: LocalManifest): JobResult['undeclaredPinCategories'] {
    const { gameId, pinCategories } = run.job;
    const locations = Object.entries(written.locations);
    const part = (current: boolean) =>
        Object.fromEntries(locations.filter(([id]) => run.current.has(id) === current));
    return [
        ...undeclaredPinCategories(gameId, part(true), pinCategories).map(line => ({
            from: 'current' as const,
            line,
        })),
        ...undeclaredPinCategories(gameId, part(false), pinCategories).map(line => ({
            from: 'earlier build' as const,
            line: `${line}; in a map an earlier build left, which rebuilding it replaces`,
        })),
    ];
}

/* Whether the run lists exactly what it built. Without recorded entries (first run, or older
 * stamps) a failed asset's earlier listing isn't known, and a partial source builds only some of
 * the game's assets: both add to the earlier index rather than replace it. */
function replacesIndex(run: Run): boolean {
    return !run.result.cancelled && run.stamps.knowIndex && !run.job.partial;
}

/* whether a file is there; only its absence is no, anything else (no permission) throws */
function isThere(file: string): boolean {
    try {
        fs.statSync(file);
        return true;
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return false;
        throw e;
    }
}

const hasMaps = (outDir: string) =>
    [MANIFEST, ASSETS_MANIFEST].some(f => isThere(path.join(outDir, f)));

/* Every map is this run's when it replaced the index, or when there were none before it. */
function recordJobRun(run: Run, hadMaps: boolean): void {
    const { outDir, assetCode } = run.job;
    const { result } = run;
    const replacedAll = replacesIndex(run) || !hadMaps;
    recordRun(
        outDir,
        { outcome: runOutcome(result), built: result.built, replacedAll },
        assetCode,
        new Date(),
    );
}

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
        /* nothing recognised in the inputs (a wrong or empty folder) says nothing about what an
         * earlier run built: finishing as a complete run would delete all of it */
        if (assets.length === 0) {
            return {
                built: 0,
                upToDate: 0,
                failed: 0,
                cancelled: false,
                undeclaredPinCategories: [],
            };
        }
        /* checked before the writer writes them: a build into an empty folder holds only its own */
        const hadMaps = hasMaps(job.outDir);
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
            builtIds: new Set(),
            current: new Set(),
        };
        const queue: AssetDescriptor[] = [];
        for (const asset of assets) {
            if (!run.stamps.isUpToDate(asset.id)) {
                queue.push(asset);
                continue;
            }
            run.result.upToDate++;
            const index = run.stamps.indexOf(asset.id);
            run.writer.keep(index);
            for (const id of index.locations) run.current.add(id);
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
        const written = run.writer.finish({ complete: replacesIndex(run) });
        failUnjoinedNavs(run, assets, written);
        run.result.undeclaredPinCategories = pinCategoryReport(run, written);
        run.stamps.save();
        recordJobRun(run, hadMaps);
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
