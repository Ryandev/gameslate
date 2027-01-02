import fs from 'node:fs';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { GameMemory, GamePlugin } from '@mabelguide/sdk/plugin';
import {
    declaredPinCategories,
    minSdkProblem,
    type DeclaredPinCategories,
    type GameManifest,
    type GamePack,
    type PluginManifest,
    type RefusedPlugin,
} from '@mabelguide/sdk';
import {
    type WasmFile,
    inspectPlugin,
    readPluginManifest,
    REGISTRY_DIR,
    type InspectedPlugin,
    type InspectOptions,
    type OpenGames,
} from '@mabelguide/sdk/host';
import { assetCodeHash, type InstalledAssetCode } from '../assets/build-record.js';
import { pinnedSources, type PinnedSource } from '../config/build-pins.js';
import { pluginFolderProblem, type PcGameFolders } from '../game-folders/game-folders.js';
import type { PackProvider } from '../pack/pack-views.js';
import { packsSource, type PackSource } from '../pack/pack-source.js';
import { byGamePacks } from '../pack/by-game-packs.js';
import type { KnownEntry } from '../install/known-plugins.js';
import { WITHDRAWN_REFUSAL } from '../install/withdrawn.js';
import { monotonicMs } from '@mabelguide/sources';
import { loadEngines } from './load-engine.js';
import type { SessionRoute } from './plugin-opener.js';
import { releasePinned } from './release-pin.js';

/*
 * Loads plugins from plugin folders (docs/plugin-architecture.md): each `<dir>/<plugin>/` holds a
 * manifest.json and the code file it names. A plugin for another contract version, or whose code
 * doesn't match the manifest's hash, is refused; one tested with other core versions loads with
 * a warning. A plugin that fails never stops the core: it's skipped and listed, with the reason,
 * in the cog (`refused`). Folders later in the list override earlier ones (a player's install
 * over the presets).
 *
 * The checks and the sandboxes are the sdk's (`@mabelguide/sdk/host`, the same ones plugin repos
 * test with): live code (packs and memory sources) runs in a QuickJS sandbox per plugin.
 * Asset code runs in its own sandbox, in a worker, when an extraction job runs (assets/). No
 * plugin code runs anywhere else.
 */

/** What an extraction job for one game needs from its plugin. */
export interface GameAssets {
    pluginId: string;
    code: string;
    /** the code's plugin and pinned hash: what a build records it was built with (SETTINGS-46) */
    assetCode: InstalledAssetCode;
    wasm: WasmFile[];
    /** the pin categories its pack declares, which extracted pins are checked against */
    pinCategories: DeclaredPinCategories;
}

export interface LoadedPlugins {
    plugins: Array<{ manifest: PluginManifest; dir: string }>;
    packs: GamePack[];
    /** the memory sources, each with the builds its manifest lists */
    sources: PinnedSource[];
    /** each game's asset code (assets.js), its WebAssembly and the plugin it's from, for
     * extraction jobs, with the pin categories its pack declares (to check extracted pins) */
    assets: Map<string, GameAssets>;
    /** each game's registry data: the `registry/` folder of the plugin that carries it */
    registry: Map<string, string>;
    /** each game's registry manifest, as the registry check passed it */
    registryManifests: Map<string, GameManifest>;
    /** plugins found but not loaded because the player hid them */
    hidden: Array<{ manifest: PluginManifest; dir: string }>;
    /** plugins found but not loaded, with the reason (shown in the cog) */
    refused: RefusedPlugin[];
    /** each loaded plugin's live sandbox, by plugin id, freed once a reload replaces it
     * (`disposeReplaced`) */
    sandboxes: Map<string, { dispose: () => void; describedSha256: string | null }>;
    /** each loaded plugin by game's open games, by game id: its pack is asked of them and its
     * sources open them (GAMECODE-09, 12) */
    byGame: Map<string, OpenGames>;
}

export interface LoadOptions {
    coreVersion: string;
    log: (line: string) => void;
    /** each failure of a plugin's live code, as a problem record (docs/specs/reports.md) */
    onProblem?: InspectOptions['onProblem'];
    /** a plugin the player hid (a preset): found, listed as hidden, not loaded */
    isHidden?: (candidate: { manifest: PluginManifest; dir: string }) => boolean;
    /** the last load: a plugin whose folder and manifest are unchanged keeps its loaded code, so
     * a reload after one plugin's install doesn't interrupt another's running game */
    previous?: LoadedPlugins;
    /** the game folders on this PC: a plugin asking for a folder that leads somewhere no plugin
     * may read is refused (SETTINGS-41..43), checked on every load since a link may have changed */
    gameFolders: PcGameFolders;
    /** a plugin the index takes back (PLUGINS-99): found, listed as refused, not loaded */
    isWithdrawn?: (candidate: { manifest: PluginManifest; dir: string }) => boolean;
    /** the release's own index of known plugins (a test gives its own), WINGAME-02 */
    known?: readonly KnownEntry[];
    /** only the plugin in this folder is loaded (the developer build's one plugin folder) */
    only?: string;
    /** the sdk version this core speaks, for a plugin's `minSdk`: a test gives its own */
    sdkVersion?: string;
    /** where a loaded source's sessions are made: the daemon's opener, which runs each open in an
     * engine of its own (PLUGINLOAD-14). With none, the load's own sandbox makes them. */
    route?: SessionRoute;
    /** with a route, a plugin by game still opens its games here: a launch wrapper's, which reads an
     * update when a game's file is refused (GAMECODE-13) */
    gamesOpenHere?: boolean;
    /** asked before each plugin: true stops the load, and the plugins loaded so far are what it
     * returns (a launch wrapper's game that ended, PLUGINLOAD-54) */
    stopped?: () => boolean;
}

export type Candidate = { manifest: PluginManifest; dir: string };

/** Whether two folder paths name one folder: Windows' paths differ by letter case alone. */
export function sameFolder(a: string, b: string, windows = path.sep === '\\'): boolean {
    const [x, y] = [path.resolve(a), path.resolve(b)];
    return windows ? x.toLowerCase() === y.toLowerCase() : x === y;
}

/** Every plugin folder's manifest (for one id, the last folder wins), and the folders whose
 * manifest can't be read. */
function discover(
    dirs: readonly string[],
    log: LoadOptions['log'],
    only?: string,
    sdkVersion?: string,
): { found: Candidate[]; refused: RefusedPlugin[] } {
    const byId = new Map<string, Candidate>();
    const refused: RefusedPlugin[] = [];
    for (const root of dirs) {
        if (!fs.existsSync(root)) continue;
        for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const dir = path.join(root, entry.name);
            if (only !== undefined && !sameFolder(dir, only)) continue;
            const read = readPluginManifest(dir, sdkVersion);
            if ('problem' in read) {
                log(`[plugins] ${dir}: ${read.problem}`);
                refused.push({ name: entry.name, version: null, reason: read.problem });
            } else byId.set(read.manifest.id, { manifest: read.manifest, dir });
        }
    }
    /* a broken folder another folder's plugin of that id overrides isn't missing */
    return { found: [...byId.values()], refused: refused.filter(r => !byId.has(r.name)) };
}

/* The names a manifest's games answer to: ids and aliases. */
const namesOf = (manifest: PluginManifest) =>
    manifest.games.flatMap(g => [g.id, ...(g.aliases ?? [])]);

/** Why `manifest` can't load beside `loaded`: a game id or alias another plugin already has
 * (the owner, its inputs and its code must all come from one plugin), or null. */
export function claimProblem(
    manifest: PluginManifest,
    loaded: readonly Candidate[],
): string | null {
    const names = new Set(namesOf(manifest));
    for (const other of loaded) {
        const taken = namesOf(other.manifest).find(n => names.has(n));
        if (taken) return `${other.manifest.id} already provides ${taken}`;
    }
    return null;
}

/* the note `inspectPlugin` makes when `testedWith` doesn't list the core (packages/sdk host/inspect.ts) */
const NOT_TESTED_WITH = / wasn't tested with core /;

function loadOne(
    quickJs: QuickJSWASMModule,
    candidate: Candidate,
    opts: LoadOptions,
): InspectedPlugin | string {
    const tooNew = minSdkProblem(candidate.manifest, opts.sdkVersion);
    if (tooNew) return tooNew;
    const inspected = inspectPlugin(quickJs, candidate.dir, candidate.manifest, opts);
    if (typeof inspected === 'string') return inspected;
    /* PLUGINS-50: a plugin this release pins was shipped with this core, so "wasn't tested with
     * core" says nothing the player or the maintainer can act on; any other warning stays */
    const shipped = releasePinned(candidate.manifest, opts.known);
    for (const w of [...inspected.warnings.filter(w => !(shipped && NOT_TESTED_WITH.test(w)))])
        opts.log(`[plugins] ${w}`);
    return inspected;
}

/* the most of a reason that is listed and logged: it can hold the plugin's words */
const REASON_CHARS = 500;

/* What an error says, cut short; even one whose message can't be made is a reason, not another error. */
export function reasonOf(error: unknown): string {
    try {
        const said = error instanceof Error ? error.message : String(error);
        return said.slice(0, REASON_CHARS);
    } catch {
        /* Recovered: the plugin is refused all the same, and the kind of fault is what is left to say. */
        return 'its error could not be read';
    }
}

export function loadSafely(
    quickJs: QuickJSWASMModule,
    candidate: Candidate,
    opts: LoadOptions,
): InspectedPlugin | string {
    try {
        return loadOne(quickJs, candidate, opts);
    } catch (e) {
        /* Recovered: a plugin that fails to load is returned as a 'failed to load' reason shown
         * to the player, and others still load */
        return `failed to load (${reasonOf(e)})`;
    }
}

/* a load this long is told in the log, so a slow start can be explained (PLUGINLOAD-34) */
const SLOW_LOAD_MS = 3000;

/* An engine for each plugin: one stopped halfway is no use to the next (PLUGINLOAD-26), and its memory
 * goes when its plugin does (PLUGINLOAD-14). The asset code is only asked its games here, in an engine
 * that goes at once: an engine never shrinks, and it fills far more than the live code. */
async function loadInOwnEngine(
    candidate: Candidate,
    opts: LoadOptions,
): Promise<InspectedPlugin | string | null> {
    const { engine, ...assetEngine } = await loadEngines(candidate.manifest);
    /* asked again once the engine is there: the game may have ended while it was made, and a
     * plugin's load is the part that can't be cut short (PLUGINLOAD-54) */
    if (opts.stopped?.()) return null;
    const started = monotonicMs();
    const loaded = loadSafely(engine, candidate, { ...opts, ...assetEngine });
    const tookMs = monotonicMs() - started;
    if (tookMs > SLOW_LOAD_MS)
        opts.log(
            `[plugins] ${candidate.manifest.id}: loading took ${(tookMs / 1000).toFixed(1)} s`,
        );
    return loaded;
}

/** `candidate`'s part of an earlier load, if its folder and manifest are unchanged. */
function reusable(previous: LoadedPlugins | undefined, candidate: Candidate): LoadedPlugins | null {
    const same = previous?.plugins.find(
        p =>
            p.dir === candidate.dir &&
            JSON.stringify(p.manifest) === JSON.stringify(candidate.manifest),
    );
    if (!previous || !same) return null;
    const games = new Set(same.manifest.games.map(g => g.id));
    const ofGames = <T>(m: Map<string, T>) => new Map([...m].filter(([g]) => games.has(g)));
    return {
        plugins: [same],
        packs: previous.packs.filter(p => games.has(p.id)),
        sources: previous.sources.filter(s => games.has(s.gameId)),
        assets: ofGames(previous.assets),
        registry: ofGames(previous.registry),
        registryManifests: ofGames(previous.registryManifests),
        hidden: [],
        refused: [],
        sandboxes: new Map([...previous.sandboxes].filter(([id]) => id === same.manifest.id)),
        byGame: ofGames(previous.byGame),
    };
}

function addLoaded(out: LoadedPlugins, part: LoadedPlugins): void {
    out.plugins.push(...part.plugins);
    out.packs.push(...part.packs);
    out.sources.push(...part.sources);
    for (const [game, value] of part.assets) out.assets.set(game, value);
    for (const [game, value] of part.registry) out.registry.set(game, value);
    for (const [game, value] of part.registryManifests) out.registryManifests.set(game, value);
    for (const [id, sandbox] of part.sandboxes) out.sandboxes.set(id, sandbox);
    for (const [game, open] of part.byGame) out.byGame.set(game, open);
}

/** One game's asset code as installed: the plugin's hash and version, with the game's own
 * `mapsSince` (SETTINGS-152), which the manifest leaves out for a game whose maps it never says. */
export function assetCodeOf(
    manifest: PluginManifest,
    gameId: string,
    assetsSha256: string,
): InstalledAssetCode {
    const mapsSince = manifest.games.find(g => g.id === gameId)?.mapsSince;
    return {
        pluginId: manifest.id,
        name: manifest.name,
        version: manifest.version,
        sha256: assetCodeHash(assetsSha256, manifest.wasm ?? []),
        ...(mapsSince === undefined ? {} : { mapsSince }),
    };
}

/* The game's pack with its views asked of the plugin where the route has it open. */
const routedPack = (pack: GamePack, pluginId: string, route: SessionRoute): GamePack => {
    const which = { pluginId, gameId: pack.id };
    return {
        ...pack,
        describeState: (state, context) =>
            route.withPack(which, open => open.describeState?.(state, context) ?? []),
        ui: {
            statusStrip: (state, context) =>
                route.withPack(which, open => open.ui?.statusStrip?.(state, context) ?? null),
            timelines: (state, context) =>
                route.withPack(which, open => open.ui?.timelines?.(state, context) ?? []),
        },
    };
};

/* The game's source with its sessions made in the sandbox the opener opened, never the load's; a plugin
 * by game has no `open` of its own then: the opener opens each game's file, in an engine that closes
 * after its last session, so no copy is left in the load's (GAMECODE-19). Its functions hold the game's
 * id and not `source`, which holds the load's engine. */
function routedSource(source: GamePlugin, pluginId: string, route: SessionRoute) {
    const { gameId } = source;
    return {
        ...source,
        open: undefined,
        createSession: (memory: GameMemory) => route.createSession({ pluginId, gameId }, memory),
        switchedOff: () => route.switchedOff(pluginId, gameId),
        holdWhileRead: () => route.holdWhileRead(pluginId, gameId),
    };
}

/* What the opener knows a load by, when the load's own sandbox has nothing left to answer: its engine
 * goes now, not with the plugin (PLUGINLOAD-02). */
function letGo(
    inspected: InspectedPlugin,
    log: (line: string) => void,
): {
    dispose: () => void;
    describedSha256: string | null;
} {
    try {
        inspected.dispose();
    } catch (e) {
        /* Recovered: nothing refers to its engine any more, so its memory goes all the same, and the other
         * plugins load. */
        log(`[plugins] ${inspected.manifest.id}: letting its load go failed: ${reasonOf(e)}`);
    }
    return { dispose: () => undefined, describedSha256: inspected.describedSha256 };
}

/* What the plugin answers with: through the route, where the opener has it open, or from the load's own
 * sandbox. A plugin by game keeps its engine either way: a page asks it for a game's pack (GAMECODE-09). */
function answersOf(
    pluginId: string,
    inspected: InspectedPlugin,
    { route, gamesOpenHere, log }: Pick<LoadOptions, 'route' | 'gamesOpenHere' | 'log'>,
): {
    packs: GamePack[];
    sources: readonly GamePlugin[];
    sandbox: ReturnType<typeof letGo>;
} {
    const { live, byGame } = inspected;
    if (!route || (byGame && gamesOpenHere))
        return { packs: [...live.packs], sources: live.sources, sandbox: inspected };
    return {
        packs: live.packs.map(pack => routedPack(pack, pluginId, route)),
        sources: live.sources.map(source => routedSource(source, pluginId, route)),
        sandbox: byGame ? inspected : letGo(inspected, log),
    };
}

/** The loaded parts of one plugin that passed `loadOne`. */
export function partOf(
    candidate: Candidate,
    inspected: InspectedPlugin,
    opts: Pick<LoadOptions, 'known' | 'route' | 'gamesOpenHere' | 'log'>,
): LoadedPlugins {
    const { byGame } = inspected;
    const pinned = releasePinned(candidate.manifest, opts.known);
    const pluginId = candidate.manifest.id;
    const { packs, sources, sandbox } = answersOf(pluginId, inspected, opts);
    const part: LoadedPlugins = {
        plugins: [candidate],
        packs,
        sources: pinnedSources(candidate.manifest, sources).map(source => ({
            ...source,
            releasePinned: pinned,
        })),
        assets: new Map(),
        registry: new Map(),
        registryManifests: new Map(),
        hidden: [],
        refused: [],
        sandboxes: new Map([[pluginId, sandbox]]),
        byGame: new Map(),
    };
    if (byGame) for (const game of candidate.manifest.games) part.byGame.set(game.id, byGame.games);
    for (const game of inspected.assets?.games ?? []) {
        if (inspected.assets)
            part.assets.set(game, {
                pluginId: candidate.manifest.id,
                code: inspected.assets.code,
                assetCode: assetCodeOf(candidate.manifest, game, inspected.assets.sha256),
                wasm: inspected.assets.wasm,
                pinCategories: byGame
                    ? (byGame.pinCategories.get(game) ?? 'no pack')
                    : declaredPinCategories(inspected.live.packs, game),
            });
    }
    /* one plugin per game (claimProblem refuses a second), so one registry folder per game */
    for (const game of inspected.registryGames)
        part.registry.set(game, path.join(candidate.dir, REGISTRY_DIR));
    for (const [game, manifest] of Object.entries(inspected.registryManifests))
        part.registryManifests.set(game, manifest);
    return part;
}

/** The one call the loaded plugins hand a game's pack out through (GAMECODE-09). A one-file plugin
 * answers at once from what the load described; a plugin by game opens the game's file, once.
 * Made for each load: a reload makes a new one, so nothing it kept outlives the plugins' reload. */
export function packSourceOf(plugins: LoadedPlugins): PackSource {
    const files = packsSource(plugins.packs);
    const byGame = byGamePacks(plugins.byGame);
    return {
        lists: gameId => byGame.lists(gameId) || files.lists(gameId),
        ask: gameId => (byGame.lists(gameId) ? byGame.ask(gameId) : files.ask(gameId)),
    };
}

/** Each loaded game's plugin id and version, for the PackCatalog. */
export function packProvidersOf(plugins: LoadedPlugins['plugins']): Map<string, PackProvider> {
    return new Map(
        plugins.flatMap(({ manifest: { id, version, games } }) =>
            games.map((g): [string, PackProvider] => [g.id, { id, version }]),
        ),
    );
}

/* what each load was made with: a launch wrapper's reload of an updated plugin loads as the first
 * load did, and tells its failures where the first did (GAMECODE-28) */
export const loadedWith = new WeakMap<LoadedPlugins, LoadOptions>();

export async function loadPlugins(
    dirs: readonly string[],
    opts: LoadOptions,
): Promise<LoadedPlugins> {
    const out: LoadedPlugins = {
        plugins: [],
        packs: [],
        sources: [],
        assets: new Map(),
        registry: new Map(),
        registryManifests: new Map(),
        hidden: [],
        refused: [],
        sandboxes: new Map(),
        byGame: new Map(),
    };
    /* without `previous`, which holds its own: kept, every reload would keep every earlier load alive */
    const { previous: _previous, ...withoutPrevious } = opts;
    loadedWith.set(out, withoutPrevious);
    const { found, refused } = discover(dirs, opts.log, opts.only, opts.sdkVersion);
    out.refused = refused;
    out.hidden = found.filter(c => opts.isHidden?.(c) ?? false);
    const taken = found.filter(c => !out.hidden.includes(c) && (opts.isWithdrawn?.(c) ?? false));
    for (const { manifest } of taken) {
        opts.log(`[plugins] not loaded: ${manifest.id} ${manifest.version} is taken back`);
        out.refused.push({
            name: manifest.id,
            version: manifest.version,
            reason: WITHDRAWN_REFUSAL,
        });
    }
    const candidates = found.filter(c => !out.hidden.includes(c) && !taken.includes(c));
    for (const candidate of candidates) {
        const { manifest } = candidate;
        const refusal =
            claimProblem(manifest, out.plugins) ?? pluginFolderProblem(manifest, opts.gameFolders);
        const kept = refusal ? null : reusable(opts.previous, candidate);
        if (kept) {
            addLoaded(out, kept);
            continue;
        }
        const loaded = refusal ?? (await loadInOwnEngine(candidate, opts));
        if (loaded === null) break;
        if (typeof loaded === 'string') {
            opts.log(`[plugins] refused ${manifest.id} ${manifest.version}: ${loaded}`);
            out.refused.push({ name: manifest.id, version: manifest.version, reason: loaded });
            continue;
        }
        addLoaded(out, partOf(candidate, loaded, opts));
    }
    return out;
}

/** Frees the sandboxes of `previous` that `next` doesn't use (plugins updated, removed or
 * hidden). Call it once the daemon runs on `next`: a sandbox in use must not be freed. */
export function disposeReplaced(previous: LoadedPlugins, next: LoadedPlugins): void {
    const kept = new Set(next.sandboxes.values());
    for (const sandbox of previous.sandboxes.values()) {
        if (!kept.has(sandbox)) sandbox.dispose();
    }
}

/** The plugin in `dir` as the installer checks it: loaded, or the reason it can't be. The caller
 * frees it. A plugin by game is only started: its games are opened one at a time (GAMECODE-22). */
export function startForInstall(
    quickJs: QuickJSWASMModule,
    dir: string,
    manifest: PluginManifest,
    opts: InspectOptions & Pick<LoadOptions, 'gameFolders'>,
): InspectedPlugin | string {
    const folders = pluginFolderProblem(manifest, opts.gameFolders);
    return folders ?? inspectPlugin(quickJs, dir, manifest, opts);
}

/** For the installer: why the plugin in `dir` can't run, or null. Its sandbox is freed at once,
 * since only the reload that follows runs it. */
export function inspectForInstall(
    quickJs: QuickJSWASMModule,
    dir: string,
    manifest: PluginManifest,
    opts: InspectOptions & Pick<LoadOptions, 'gameFolders'>,
): string | null {
    const folders = pluginFolderProblem(manifest, opts.gameFolders);
    if (folders) return folders;
    const inspected = inspectPlugin(quickJs, dir, manifest, opts);
    if (typeof inspected === 'string') return inspected;
    inspected.dispose();
    return null;
}
