import createDebug from 'debug';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import {
    undeclaredPinCategories,
    type AssetDescriptor,
    type DeclaredPinCategories,
    type InputPick,
    type LocalManifest,
} from '@mabelguide/sdk';
import { errorText, type BuiltAsset, type WasmFile } from '@mabelguide/sdk/host';
import { monotonicMs } from '@mabelguide/sources';
import { recordEnded, recordRun, recordStarted, type AssetCode } from './build-record.js';
import {
    currentLocationFirst,
    heldFailure,
    waitsForParts,
    type Held,
} from '@mabelguide/sdk/assets-core';
import { bringForward } from './job-priority.js';
import { rest, restMs, restPacer } from './job-rest.js';
import { builtEvent, failureLine, hasMaps, partsToRedo } from './job-format.js';
import { listAssets, openSandbox } from './job-listing.js';
import { listedNavs, unjoinedNavs } from './nav-check.js';
import { AssetStamps, runKey } from './stamps.js';
import type { WebpEncoder } from './webp.js';
import { AssetWriter } from './writer.js';
import { daemonListsGap, TrailingFlush, type Later } from './trailing-flush.js';

export { rest, restMs };
const debug = createDebug('mabel:assets');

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
    /** the place the player is in now: the part that builds it is built first (MAP-51) */
    firstLocation?: string | null;
    /** a build run while the game is being read: one builder thread at low priority, so the
     * game's own frame rate is the last thing it takes (MAP-86) */
    gentle?: boolean;
    /** a monotonic clock in ms for the once-a-second write of the lists (ASSETS-71); a test steps it */
    now?: () => number;
    /** runs `fn` after `ms` and returns what cancels it (the trailing write, ASSETS-73); a test
     * holds it. The default is an unref'd timer. */
    later?: Later;
}

export type JobEvent =
    | { kind: 'listed'; total: number; notes: string[] }
    /* a builder took it: several run at once across builder threads */
    | { kind: 'started'; id: string; label: string }
    /* a gentle builder is resting between parts (MAP-321); the next `started` ends it */
    | { kind: 'resting' }
    /* `locations`: the places whose maps this part has just written into the index (MAP-52);
     * `entries`: how many other things it listed (icons, maps, meshes, walk data: MAP-140) */
    | {
          kind: 'built';
          id: string;
          label: string;
          done: number;
          total: number;
          locations: string[];
          entries: number;
      }
    /* the lists naming the places of the parts built so far are on disk: screens may read them (ASSETS-74) */
    | { kind: 'listsWritten' }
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

const nothingBuilt = (): JobResult => ({
    built: 0,
    upToDate: 0,
    failed: 0,
    cancelled: false,
    undeclaredPinCategories: [],
});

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
    /** the game a gentle build was for has quit: rests end and stop (MAP-480) */
    isHurried?: () => boolean;
    log: (l: string) => void;
    /** hands over the way to tell the run the player entered a place (MAP-330) */
    watchPlace?: (move: (place: string | null) => void) => void;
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
    /** the first part that failed, and why (logFailure) */
    failures: Array<{ label: string; error: string }>;
    /** parts built again for their pictures' format (MAP-118), and the count each leaves once rebuilt */
    redo: Map<string, 'upToDate' | 'built'>;
    /** assets written this run (the others counted were up to date) */
    builtIds: Set<string>;
    /** locations this plugin's asset code built: written this run, or kept as up to date */
    current: Set<string>;
    /** the timer that lists a part the once-a-second write held back (ASSETS-73) */
    trailing: TrailingFlush;
}

/* builds stale assets off a shared queue until it's empty or the run is cancelled */
async function drain(run: Run, queue: AssetDescriptor[], builder: AssetBuilder): Promise<void> {
    const nextRest = restPacer(run.job.gentle === true);
    for (let asset = queue.shift(); asset; asset = queue.shift()) {
        if (run.hooks.isCancelled()) {
            run.result.cancelled = true;
            return;
        }
        run.hooks.onEvent({ kind: 'started', id: asset.id, label: asset.label });
        const began = monotonicMs();
        try {
            const built = await builder.build(asset.id);
            if (store(run, asset, built)) storeHeld(run);
        } catch (e) {
            /* Recovered: one asset failing to build is recorded against that asset (fail) so the
             * rest of the run continues */
            fail(run, asset, errorText(e));
        }
        if (!builder.isAlive()) return;
        /* a build beside a running game takes half the thread's time: Node sets no priority for
         * one thread, so it rests as long as each part took, in rests of a few seconds (MAP-322) */
        const hurried = () => run.hooks.isHurried?.() === true;
        const quit = hurried();
        const restFor = quit ? 0 : nextRest(queue.length, monotonicMs() - began);
        if (restFor > 0) run.hooks.onEvent({ kind: 'resting' });
        await rest(restFor, () => run.hooks.isCancelled() || hurried());
    }
}

/* Writes a built asset unless a mesh of it links to an atlas, or a layer of it draws a floorplan,
 * another asset hasn't written yet (builder threads finish in any order); then it's held, and
 * false. */
function store(run: Run, asset: AssetDescriptor, built: BuiltAsset): boolean {
    let written: ReturnType<AssetWriter['write']>;
    try {
        const waitsFor = waitsForParts(run.writer, built);
        if (waitsFor.length) {
            run.held.push({ asset, built, waitsFor });
            return false;
        }
        written = run.writer.write(built.outputs, built.binaries);
        run.stamps.built(asset.id, written);
        /* with the part, not at the run's end: a killed process keeps the parts it stored (MAP-323) */
        run.stamps.save();
        for (const id of written.index.locations) run.current.add(id);
        run.trailing.arm();
    } catch (e) {
        /* Recovered: a failed write is recorded against the asset (fail) and the caller is told
         * it was not stored (false) */
        fail(run, asset, errorText(e));
        return false;
    }
    run.result.built++;
    const redone = run.redo.get(asset.id);
    if (redone) run.result[redone]--;
    run.redo.delete(asset.id);
    run.builtIds.add(asset.id);
    run.hooks.onEvent(builtEvent(asset, doneCount(run), run.total, written.index));
    run.trailing.landed(written.index.locations.length + written.index.entries.length > 0);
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
    for (const h of held) fail(run, h.asset, heldFailure(h, held, reasons));
}

function fail(run: Run, asset: AssetDescriptor, error: string): void {
    run.result.failed++;
    /* a built part whose redo fails is a failure, no longer a build */
    if (run.redo.get(asset.id) === 'built') run.result.built--;
    run.failedIds.push(asset.id);
    run.failures.push({ label: asset.label, error });
    run.writer.keep(run.stamps.indexOf(asset.id), run.stamps.formatOf(asset.id));
    run.stamps.failed(asset.id);
    run.hooks.onEvent({
        kind: 'failed',
        id: asset.id,
        label: asset.label,
        error,
        done: doneCount(run),
        total: run.total,
    });
}

/* A stop or a failure still lists the parts the once-a-second write held back, so a restart skips
 * them (ASSETS-72); the trailing timer is cleared with it. */
function buildAndFlush(
    run: Run,
    queue: AssetDescriptor[],
    kept: readonly AssetDescriptor[],
    builders: readonly AssetBuilder[],
): Promise<void> {
    return buildQueued(run, queue, kept, builders).finally(() =>
        run.trailing.end(() => run.writer.flush()),
    );
}

/* Builds the stale parts, then those whose pictures are in another format than this run's code
 * writes (MAP-118): kept ones, and any built before the format was known. Leftovers fail. */
async function buildQueued(
    run: Run,
    queue: AssetDescriptor[],
    kept: readonly AssetDescriptor[],
    builders: readonly AssetBuilder[],
): Promise<void> {
    const stale = [...queue];
    await Promise.all(builders.map(b => drain(run, queue, b)));
    const built = stale.filter(a => run.builtIds.has(a.id));
    const redo = run.result.cancelled
        ? []
        : partsToRedo(run.writer.writtenFormat, { kept, built }, id => run.stamps.getFiles(id));
    for (const a of redo) run.redo.set(a.id, kept.includes(a) ? 'upToDate' : 'built');
    await Promise.all(builders.map(b => drain(run, redo, b)));
    if (!run.result.cancelled) failRemaining(run, [...queue, ...redo]);
    failHeld(run);
}

/* what's left when every builder died: failed, so the job ends instead of waiting forever */
function failRemaining(run: Run, queue: AssetDescriptor[]) {
    for (let asset = queue.shift(); asset; asset = queue.shift())
        fail(run, asset, 'no builder thread was left to build it');
}

const doneCount = (run: Run) =>
    Math.min(run.total, run.result.built + run.result.upToDate + run.result.failed);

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
        run.failures.push({ label: owner?.label ?? `Walk data of ${bad.layer}`, error });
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

/* A partial run adds to the maps earlier ones left, so it replaces none of them; but a retry that
 * kept parts (up to date: stamped with this run's key, so by this code), whose stamps all carry
 * that key and cover every map the manifest now lists, holds only maps this code built or kept
 * (SETTINGS-190). So does a partial run that rebuilt every part, where the stamps say what each
 * earlier part listed. A cancelled run's stamps are only those of the parts it got to. */
function keptOnlyThisCodesParts(run: Run, written: LocalManifest): boolean {
    return (
        !run.result.cancelled &&
        run.stamps.knowIndex &&
        run.stamps.allMatchKey() &&
        run.stamps.coversLocations(Object.keys(written.locations))
    );
}

/* Every map is this run's when it replaced the index, or when there were none before it. */
function recordJobRun(run: Run, hadMaps: boolean, written: LocalManifest): void {
    const { outDir, assetCode } = run.job;
    const { result } = run;
    const replacedAll = replacesIndex(run) || !hadMaps || keptOnlyThisCodesParts(run, written);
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
        const { assets, notes } = listAssets(sandbox, job);
        hooks.onEvent({ kind: 'listed', total: assets.length, notes });
        /* nothing recognised in the inputs (a wrong or empty folder) says nothing about what an
         * earlier run built: finishing as a complete run would delete all of it */
        if (assets.length === 0) {
            recordEnded(job.outDir, 'failed', job.assetCode);
            return nothingBuilt();
        }
        /* checked before the writer writes them: a build into an empty folder holds only its own */
        const hadMaps = hasMaps(job.outDir);
        /* before the first part is written: a run cut short from here on is found unfinished */
        recordStarted(job.outDir, job.assetCode, new Date());
        const writer = new AssetWriter(job.outDir, job.gameId, webp, daemonListsGap(job.now));
        const run: Run = {
            job,
            hooks,
            writer,
            trailing: new TrailingFlush(writer, job.later, hooks.onEvent),
            stamps: new AssetStamps(job.outDir, runKey(job)),
            result: nothingBuilt(),
            total: assets.length,
            held: [],
            failedIds: [],
            failures: [],
            redo: new Map(),
            builtIds: new Set(),
            current: new Set(),
        };
        const stale: AssetDescriptor[] = [];
        const kept: AssetDescriptor[] = [];
        for (const asset of assets) {
            if (!run.stamps.isUpToDate(asset.id)) {
                stale.push(asset);
                continue;
            }
            kept.push(asset);
            run.result.upToDate++;
            const index = run.stamps.indexOf(asset.id);
            run.writer.keep(index, run.stamps.formatOf(asset.id));
            for (const id of index.locations) run.current.add(id);
            run.writer.keepFiles(run.stamps.getFiles(asset.id));
            hooks.onEvent({
                kind: 'upToDate',
                id: asset.id,
                label: asset.label,
                done: doneCount(run),
                total: run.total,
            });
        }
        /* the player's place first, so its map is stored while the rest build (MAP-51) */
        const queue = currentLocationFirst(stale, job.firstLocation);
        hooks.watchPlace?.(place => bringForward(queue, place));
        const count = Math.min(parallel?.count ?? 1, queue.length);
        for (let i = 0; i < count; i++)
            builders.push(parallel ? parallel.spawn() : localBuilder(quickJs, job, hooks.log));
        if (queue.length) await buildAndFlush(run, queue, kept, builders);
        const written = run.writer.finish({ complete: replacesIndex(run) });
        failUnjoinedNavs(run, assets, written);
        run.result.undeclaredPinCategories = pinCategoryReport(run, written);
        run.stamps.save();
        recordJobRun(run, hadMaps, written);
        if (runOutcome(run.result) === 'failed')
            debug(failureLine(job.gameId, run.failures, run.result, hadMaps));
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
