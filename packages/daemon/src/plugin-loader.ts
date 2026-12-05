import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { GamePack, PluginManifest } from '@gameslate/sdk';
import {
    inspectPlugin,
    loadQuickJs,
    readPluginManifest,
    REGISTRY_DIR,
    type InspectedPlugin,
} from '@gameslate/sdk/host';
import type { AfterAssetsContext, GamePlugin, PluginExtractModule } from '@gameslate/sources';

/*
 * Loads plugins from plugin folders (docs/plugin-architecture.md): each `<dir>/<plugin>/` holds a
 * manifest.json and the code file it names. A plugin for another contract version, or whose code
 * doesn't match the manifest's hash, is refused; one tested with other core versions loads with
 * a warning. A plugin that fails never stops the core: it's reported and skipped. Folders later in
 * the list override earlier ones (a player's install over the presets).
 *
 * The checks and the sandboxes are the sdk's (`@gameslate/sdk/host`, the same ones plugin repos
 * test with): live code (packs and memory sources) runs in a QuickJS sandbox per plugin.
 * Asset code runs in its own sandbox, in a worker, when an extraction job runs (assets/). A
 * plugin's `extract` module (after-assets steps) is the one part that still runs unsandboxed.
 */

export interface LoadedPlugins {
    plugins: Array<{ manifest: PluginManifest; dir: string }>;
    packs: GamePack[];
    sources: GamePlugin[];
    /** each game's asset code (assets.js) and the plugin it's from, for extraction jobs */
    assets: Map<string, { pluginId: string; code: string }>;
    /** each game's registry data: the `registry/` folder of the plugin that carries it */
    registry: Map<string, string>;
    /** each game's after-assets step (a plugin's extract module) */
    afterAssets: Map<string, (ctx: AfterAssetsContext) => Promise<void>>;
    /** plugins found but not loaded because the player hid them */
    hidden: Array<{ manifest: PluginManifest; dir: string }>;
}

export interface LoadOptions {
    coreVersion: string;
    log: (line: string) => void;
    /** a plugin the player hid (a preset): found, listed as hidden, not loaded */
    isHidden?: (candidate: { manifest: PluginManifest; dir: string }) => boolean;
    /** the last load: a plugin whose folder and manifest are unchanged keeps its loaded code, so
     * a reload after one plugin's install doesn't interrupt another's running game */
    previous?: LoadedPlugins;
}

type Candidate = { manifest: PluginManifest; dir: string };

/** Every plugin folder's manifest; for one id, the last folder wins. */
function discover(dirs: readonly string[], log: LoadOptions['log']): Candidate[] {
    const byId = new Map<string, Candidate>();
    for (const root of dirs) {
        if (!fs.existsSync(root)) continue;
        for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const dir = path.join(root, entry.name);
            const read = readPluginManifest(dir);
            if ('problem' in read) log(`[plugins] ${dir}: ${read.problem}`);
            else byId.set(read.manifest.id, { manifest: read.manifest, dir });
        }
    }
    return [...byId.values()];
}

function isExtractModule(m: unknown): m is PluginExtractModule {
    return typeof m === 'object' && m !== null && 'id' in m && typeof m.id === 'string';
}

/** The Python renderer's hooks (unsandboxed until that renderer is ported), or why not. */
async function loadExtract(
    { manifest, dir }: Candidate,
    file: string,
): Promise<PluginExtractModule | string> {
    /* keyed by the file's hash: Node caches a module per URL, and an update or rollback puts
     * other code at the same path */
    const url = pathToFileURL(path.join(dir, file));
    url.searchParams.set('sha256', manifest.extract?.sha256 ?? '');
    const imported: unknown = await import(url.href);
    const mod: unknown =
        typeof imported === 'object' && imported !== null
            ? Reflect.get(imported, 'default')
            : undefined;
    if (!isExtractModule(mod)) return 'its extractor code has no default export';
    return mod.id === manifest.id ? mod : `its extractor code says it is ${mod.id}`;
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

async function loadOne(
    quickJs: QuickJSWASMModule,
    candidate: Candidate,
    opts: LoadOptions,
): Promise<{ inspected: InspectedPlugin; extract: PluginExtractModule | null } | string> {
    const inspected = inspectPlugin(quickJs, candidate.dir, candidate.manifest, opts);
    if (typeof inspected === 'string') return inspected;
    for (const w of inspected.warnings) opts.log(`[plugins] ${w}`);
    const file = candidate.manifest.extract?.file;
    const extract = file ? await loadExtract(candidate, file) : null;
    if (typeof extract === 'string') return extract;
    const own = new Set(candidate.manifest.games.map(g => g.id));
    const foreign = [...(extract?.afterAssets?.keys() ?? [])].find(g => !own.has(g));
    if (foreign) return `its after-assets steps name ${foreign}, which isn't one of its games`;
    return { inspected, extract };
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
        afterAssets: ofGames(previous.afterAssets),
        hidden: [],
    };
}

function addLoaded(out: LoadedPlugins, part: LoadedPlugins): void {
    out.plugins.push(...part.plugins);
    out.packs.push(...part.packs);
    out.sources.push(...part.sources);
    for (const [game, value] of part.assets) out.assets.set(game, value);
    for (const [game, value] of part.registry) out.registry.set(game, value);
    for (const [game, value] of part.afterAssets) out.afterAssets.set(game, value);
}

/** The loaded parts of one plugin that passed `loadOne`. */
function partOf(
    candidate: Candidate,
    loaded: { inspected: InspectedPlugin; extract: PluginExtractModule | null },
): LoadedPlugins {
    const { inspected, extract } = loaded;
    const part: LoadedPlugins = {
        plugins: [candidate],
        packs: [...inspected.live.packs],
        sources: [...inspected.live.sources],
        assets: new Map(),
        registry: new Map(),
        afterAssets: new Map(extract?.afterAssets ?? []),
        hidden: [],
    };
    for (const game of inspected.assets?.games ?? []) {
        if (inspected.assets)
            part.assets.set(game, { pluginId: candidate.manifest.id, code: inspected.assets.code });
    }
    /* one plugin per game (claimProblem refuses a second), so one registry folder per game */
    for (const game of inspected.registryGames)
        part.registry.set(game, path.join(candidate.dir, REGISTRY_DIR));
    return part;
}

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
        afterAssets: new Map(),
        hidden: [],
    };
    const found = discover(dirs, opts.log);
    out.hidden = found.filter(c => opts.isHidden?.(c) ?? false);
    const candidates = found.filter(c => !out.hidden.includes(c));
    if (candidates.length === 0) return out;
    const quickJs = await loadQuickJs();
    for (const candidate of candidates) {
        const { manifest } = candidate;
        const claimed = claimProblem(manifest, out.plugins);
        const kept = claimed ? null : reusable(opts.previous, candidate);
        if (kept) {
            addLoaded(out, kept);
            continue;
        }
        const loaded =
            claimed ??
            (await loadOne(quickJs, candidate, opts).catch(
                (e: unknown) => `failed to load (${e instanceof Error ? e.message : String(e)})`,
            ));
        if (typeof loaded === 'string') {
            opts.log(`[plugins] refused ${manifest.id} ${manifest.version}: ${loaded}`);
            continue;
        }
        addLoaded(out, partOf(candidate, loaded));
    }
    return out;
}
