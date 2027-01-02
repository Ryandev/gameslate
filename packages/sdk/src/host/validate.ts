import { liveFileFor } from '../plugin-package/live-file.js';
import fs from 'node:fs';
import path from 'node:path';
import type { PackData } from '../pack/pack.js';
import { MABEL_IMPORT_SDK, type PluginManifest } from '../plugin-package/manifest.js';
import { compareVersions } from '../plugin-package/permissions.js';
import { programSystems } from '../plugin-package/program-system.js';
import type { GamePlugin } from '../plugin/contract.js';
import { repeatedCountWarnings } from '../count-repeats.js';
import {
    listReachLine,
    PROGRESS_COUNTS_REFUSED,
    progressCountProblems,
    UNREACHABLE_LISTS_REFUSED,
    unreachableListProblems,
} from '../counter-opens.js';
import { inspectPlugin, readPluginManifest, type InspectedPlugin } from './inspect.js';
import { engineStopped } from './load-watch.js';
import { loadRoomProblems } from './load-room.js';
import { loadCostLine, loadCostProblem, loadCosts } from './load-cost.js';
import { loadQuickJs } from './quickjs-guest.js';
import { errorText, PluginFault } from './quickjs-guest-core.js';
import type { WasmFile } from './wasm-host.js';
import {
    registryHintWhenProblems,
    registryPinCategoryProblems,
    registryPinCellProblems,
} from './plugin-registry.js';

/*
 * `mabel-plugin validate`: the core's own checks (inspect.ts), then the author's, which the
 * core doesn't refuse a plugin over (registry pins in a category their pack doesn't declare, a
 * manifest build no source reads, a WebAssembly import whose `minSdk` is missing, a load that comes
 * near the app's time limit or the memory it gives).
 * The bin prints `report` and `problems` and exits 1 when there are problems.
 */

export interface Validation {
    /** what the core makes of the plugin, and its warnings (empty when the core refuses it) */
    report: string[];
    /** each labelled: `refused: …` (the core won't load it), `pin category: …`, `build: …` */
    problems: string[];
}

const testedCore = ({ testedWith }: PluginManifest): string => testedWith[0] ?? '0.0.0';

export async function validatePlugin(
    builtDir: string,
    opts: {
        coreVersion?: string;
        log: (line: string) => void;
        now?: () => number;
        /** a count that opens nothing is a problem, not a warning (ITEMS-80); default PROGRESS_COUNTS_REFUSED */
        refuseProgressCounts?: boolean;
        /** a list nobody can open is a problem, not a warning (ITEMS-103); default UNREACHABLE_LISTS_REFUSED */
        refuseUnreachableLists?: boolean;
    },
): Promise<Validation> {
    const read = readPluginManifest(builtDir);
    if ('problem' in read) return { report: [], problems: [`refused: ${read.problem}`] };
    const { manifest } = read;
    const quickJs = await loadQuickJs();
    const { costs, unrunnable } = loadCosts(quickJs, builtDir, manifest);
    /* first: a load this heavy can fail the core's own checks with no more said than "interrupted" */
    const loadProblems = [...costs.flatMap(cost => loadCostProblem(cost) ?? []), ...unrunnable];
    if (engineStopped(quickJs)) return { report: [], problems: loadProblems };
    const roomProblems = await loadRoomProblems(builtDir, manifest);
    loadProblems.push(...roomProblems.map(p => `memory: ${p}`));
    /* a game's own file isn't run by the core's checks: a limit broken in them is something else's */
    const isOneFileHeavy = costs.some(
        cost => cost.game === undefined && loadCostProblem(cost) !== undefined,
    );
    const inspect = () =>
        inspectPlugin(quickJs, builtDir, manifest, {
            coreVersion: opts.coreVersion ?? testedCore(manifest),
            log: opts.log,
            ...(opts.now ? { now: opts.now } : {}),
        });
    const result = inspectedBeside(
        { hasLoadProblem: loadProblems.length > 0, isOneFileHeavy },
        inspect,
    );
    if (Array.isArray(result)) return { report: [], problems: [...loadProblems, ...result] };
    try {
        const { live, assets, registryGames, warnings } = result;
        const refuseCounts = opts.refuseProgressCounts ?? PROGRESS_COUNTS_REFUSED;
        const countProblems = live.packs.flatMap(p =>
            progressCountProblems(p.catalogue).map(w => `${p.id}: ${w}`),
        );
        const lists = listChecks(live.packs, opts.refuseUnreachableLists);
        const problems = [
            ...loadProblems,
            ...(refuseCounts ? countProblems.map(w => `design rule 12: ${w}`) : []),
            ...lists.problems,
            ...mapDataProblems(builtDir, result),
            ...registryHintWhenProblems(builtDir, registryGames, live.packs, manifest.minSdk).map(
                p => `hint: ${p}`,
            ),
            ...manifestProblems(builtDir, result),
        ];
        const sources = live.sources.map(s => `${s.gameId} (${s.supportedBuildIds.size} builds)`);
        const verdict = problems.length ? 'loads, with the problems below' : 'OK';
        return {
            report: [
                `${manifest.id} ${manifest.version} (contract ${manifest.sdkApi}): ${verdict}`,
                `  packs:   ${live.packs.map(p => p.id).join(', ') || 'none'}`,
                `  sources: ${sources.join(', ') || 'none'}`,
                `  assets:  ${assets?.games.join(', ') || 'none'}`,
                `  registry: ${registryGames.join(', ') || 'none'}`,
                ...costs.map(cost => `  ${loadCostLine(cost)}`),
                ...lists.summary,
                ...warnings.map(w => `  warning: ${w}`),
                ...singleSystemProgramWarnings(live.sources).map(w => `  warning: ${w}`),
                ...live.packs.flatMap(p =>
                    repeatedCountWarnings(p.catalogue).map(
                        w => `  warning: ${p.id}: ${w} (shown twice)`,
                    ),
                ),
                ...(refuseCounts ? [] : countProblems.map(w => `  warning: ${w} (design rule 12)`)),
                ...lists.warnings,
            ],
            problems,
        };
    } finally {
        result.dispose();
    }
}

/* What the core makes of the plugin, or why it refuses it. Beside a load problem a check that throws is
 * told after it, but for a limit that the load problem already tells better. */
function inspectedBeside(
    load: { hasLoadProblem: boolean; isOneFileHeavy: boolean },
    inspect: () => InspectedPlugin | string,
): InspectedPlugin | string[] {
    try {
        const result = inspect();
        return typeof result === 'string' ? [`refused: ${result}`] : result;
    } catch (error) {
        if (!load.hasLoadProblem) throw error;
        /* Recovered: the load problem is the answer, and what else went wrong stands after it. */
        const isLimit =
            error instanceof PluginFault &&
            (error.kind === 'over-time' || error.kind === 'over-memory');
        return isLimit && load.isOneFileHeavy ? [] : [`refused: ${errorText(error)}`];
    }
}

/**
 * What `validate` says of each game's lists (ITEMS-103): a line of how many it looked at, and each
 * list nobody can open as a warning, or as a problem once the refusal is on.
 */
function listChecks(
    packs: ReadonlyArray<Pick<PackData, 'id' | 'catalogue'>>,
    refuse = UNREACHABLE_LISTS_REFUSED,
): { summary: string[]; problems: string[]; warnings: string[] } {
    const found = packs.flatMap(p =>
        unreachableListProblems(p.catalogue).map(w => `${p.id}: ${w}`),
    );
    return {
        summary: packs.map(p => `  lists:   ${p.id}: ${listReachLine(p.catalogue)}`),
        problems: refuse ? found.map(w => `lists: ${w}`) : [],
        warnings: refuse ? [] : found.map(w => `  warning: ${w} (ITEMS-103)`),
    };
}

/**
 * A PC game whose source names program files for one system only: a player's other version of
 * it (Steam on a Deck runs a Windows build in Proton) is then not recognised, and gets no "this
 * version isn't supported yet" (PLUGINS-68, SHELL-32). A warning, never a problem.
 */
export function singleSystemProgramWarnings(
    sources: ReadonlyArray<Pick<GamePlugin, 'gameId' | 'executableHints'>>,
): string[] {
    return sources.flatMap(({ gameId, executableHints }) => {
        const named = programSystems(executableHints);
        const [only] = [...named];
        if (named.size !== 1 || only === undefined) return [];
        const lacks = only === 'Linux' ? 'Windows' : 'Linux';
        return [
            `${gameId} names only ${only} program files: name the ${lacks} program it ships under too, so the ${lacks} version is told "this version isn't supported yet"`,
        ];
    });
}

/* what the manifest says that the plugin's code doesn't bear out, each labelled */
function manifestProblems(
    builtDir: string,
    { manifest, live, assets }: Pick<InspectedPlugin, 'manifest' | 'live' | 'assets'>,
): string[] {
    return [
        ...unreadBuildProblems(manifest, live.sources).map(p => `build: ${p}`),
        ...newNameSdkProblems(manifest, assets?.wasm ?? []).map(p => `wasm: ${p}`),
        ...liveModuleProblems(builtDir, manifest).map(p => `wasm: ${p}`),
    ];
}

/**
 * Modules importing from `mabel` in a plugin whose `minSdk` lets an older app take it: that app would
 * refuse the module over its imports, where the player should read that the app is too old. The
 * app itself loads such a plugin, which works in it (BRAND-09).
 */
export function newNameSdkProblems(
    { minSdk }: { minSdk?: string | undefined },
    modules: readonly WasmFile[],
): string[] {
    if (minSdk !== undefined && compareVersions(minSdk, MABEL_IMPORT_SDK) >= 0) return [];
    return modules
        .filter(({ bytes }) =>
            WebAssembly.Module.imports(new WebAssembly.Module(bytes)).some(
                i => i.module === 'mabel',
            ),
        )
        .map(
            ({ file }) =>
                `${file} imports from \`mabel\`, which an older app refuses: set "minSdk": "${MABEL_IMPORT_SDK}" or later in manifest.json (it says ${minSdk ?? 'none'})`,
        );
}

const QUOTES = ['"', "'", '`'];

/** Live code that names one of the plugin's WebAssembly modules, which it can't call (PLUGINLOAD-36): found by
 * the module's file name as a whole string, as a call gives it, since a call may come only once a game is
 * read. A name within other words, or within another file's name, calls nothing. */
export function liveModuleProblems(
    dir: string,
    manifest: Pick<PluginManifest, 'code' | 'games' | 'wasm'>,
): string[] {
    const files = new Set(manifest.games.map(({ id }) => liveFileFor(manifest, id).file));
    return [...files].flatMap(file => {
        const code = fs.readFileSync(path.join(dir, file), 'utf8');
        return (manifest.wasm ?? [])
            .filter(({ file: name }) => QUOTES.some(quote => code.includes(quote + name + quote)))
            .map(
                module =>
                    `${file} names ${module.file}, and live code runs no WebAssembly module: call it in the asset code and keep what it makes as an asset, or do this work in the live code itself`,
            );
    });
}

/* the problems with a plugin's registry map data, each labelled */
function mapDataProblems(
    builtDir: string,
    { live, assets, registryGames }: Pick<InspectedPlugin, 'live' | 'assets' | 'registryGames'>,
): string[] {
    return [
        ...registryPinCategoryProblems(builtDir, registryGames, live.packs).map(
            p => `pin category: ${p}`,
        ),
        ...registryPinCellProblems(builtDir, registryGames).map(p => `pin cell: ${p}`),
        ...missingMapProblems(live.packs, registryGames, assets?.games ?? []).map(p => `map: ${p}`),
    ];
}

/**
 * A game that has a map (its pack doesn't say `panels.map: false`) with nowhere to get one: no
 * `registry/games/<id>/manifest.json`, and no asset code that builds its maps from the player's
 * own files. The app then offers a Map with nothing on it and says nothing of why (#997).
 */
export function missingMapProblems(
    packs: ReadonlyArray<Pick<PackData, 'id' | 'panels'>>,
    registryGames: readonly string[],
    assetGames: readonly string[],
): string[] {
    return packs
        .filter(
            p =>
                p.panels?.map !== false &&
                !registryGames.includes(p.id) &&
                !assetGames.includes(p.id),
        )
        .map(
            p =>
                `${p.id} has a map but registry/games/${p.id}/manifest.json is missing: add it, or say \`panels: { map: false }\``,
        );
}

/**
 * Builds a game's manifest entry lists that none of its sources reads. The core refuses the other
 * way (code reading a build the manifest lacks); a listed build nothing reads still asks every
 * player for a permission it never uses (mabelguide-n64's manifest test, now here).
 */
export function unreadBuildProblems(
    manifest: Pick<PluginManifest, 'games'>,
    sources: ReadonlyArray<Pick<GamePlugin, 'gameId' | 'supportedBuildIds'>>,
): string[] {
    return manifest.games.flatMap(game => {
        const read = new Set(
            sources.filter(s => s.gameId === game.id).flatMap(s => [...s.supportedBuildIds.keys()]),
        );
        return (game.builds ?? [])
            .filter(b => !read.has(b.id))
            .map(b => `${game.id} lists build ${b.id} (${b.name}), which no source reads`);
    });
}
