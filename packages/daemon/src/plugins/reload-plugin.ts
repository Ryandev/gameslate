import os from 'node:os';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import type { PinnedSource } from '../config/build-pins.js';
import { engineStopped, readPluginManifest } from '@mabelguide/sdk/host';
import { pluginFolderProblem } from '../game-folders/game-folders.js';
import { guardNotNull } from '@mabelguide/sdk';
import { updateEngines, type LoadEngines } from './load-engine.js';
import {
    claimProblem,
    loadedWith,
    loadSafely,
    partOf,
    type LoadedPlugins,
    type LoadOptions,
} from './loader.js';

/* the manifest of each plugin that failed to reload, by held load, so a version that won't load
 * is tried and said once, not at every tick (GAMECODE-28); a new version is tried again */
const failedManifests = new WeakMap<LoadedPlugins, Map<string, string>>();
function failedOf(held: LoadedPlugins): Map<string, string> {
    const have = failedManifests.get(held);
    if (have) return have;
    const made = new Map<string, string>();
    failedManifests.set(held, made);
    return made;
}

/**
 * A plugin updated while a launch wrapper runs (GAMECODE-13): the wrapper holds the manifest it
 * started with, and when a game's file no longer matches it, the plugin's folder is read again. If
 * the folder holds another manifest, that version replaces the held one, in `held`, and its
 * sources are returned; the game is found again with them, and nothing is recorded or spent. With
 * the manifest unchanged the changed file is a refusal (GAMECODE-10), and so is a version that
 * won't load: null, and what is held stays.
 */
export function reloadPlugin(
    quickJs: QuickJSWASMModule,
    held: LoadedPlugins,
    pluginId: string,
    opts: LoadOptions,
): LoadedPlugins['sources'] | null {
    const old = held.plugins.find(p => p.manifest.id === pluginId);
    if (!old) return null;
    const read = readPluginManifest(old.dir, opts.sdkVersion);
    if ('problem' in read) return null;
    if (JSON.stringify(read.manifest) === JSON.stringify(old.manifest)) return null;
    const text = JSON.stringify(read.manifest);
    const failed = failedOf(held);
    if (failed.get(pluginId) === text) return null;
    const candidate = { manifest: read.manifest, dir: old.dir };
    /* the same refusals a load makes: a game another plugin provides, a folder no plugin may read */
    const refusal =
        claimProblem(
            read.manifest,
            held.plugins.filter(p => p !== old),
        ) ?? pluginFolderProblem(read.manifest, opts.gameFolders);
    const loaded = refusal ?? loadSafely(quickJs, candidate, opts);
    if (typeof loaded === 'string') {
        opts.log(`[plugins] ${pluginId} not reloaded: ${loaded}`);
        failed.set(pluginId, text);
        return null;
    }
    failed.delete(pluginId);
    const part = partOf(candidate, loaded, opts);
    const games = new Set(old.manifest.games.map(g => g.id));
    held.sandboxes.get(pluginId)?.dispose();
    held.plugins.splice(held.plugins.indexOf(old), 1, ...part.plugins);
    held.sources.splice(
        0,
        held.sources.length,
        ...held.sources.filter(s => !games.has(s.gameId)),
        ...part.sources,
    );
    held.packs.splice(
        0,
        held.packs.length,
        ...held.packs.filter(p => !games.has(p.id)),
        ...part.packs,
    );
    for (const g of games) {
        held.byGame.delete(g);
        held.assets.delete(g);
        held.registry.delete(g);
        held.registryManifests.delete(g);
    }
    for (const [g, v] of part.byGame) held.byGame.set(g, v);
    for (const [g, v] of part.assets) held.assets.set(g, v);
    for (const [g, v] of part.registry) held.registry.set(g, v);
    for (const [g, v] of part.registryManifests) held.registryManifests.set(g, v);
    for (const [id, s] of part.sandboxes) held.sandboxes.set(id, s);
    return held.sources;
}

/** The wrapper's `reload` (`WrapperReading`): the plugin read again from its folder, with what the
 * first load was made with (so its failures are told where they were), and the sources the
 * wrapper may read now (what `switchedOn` says), or null when nothing was replaced. Each version taken
 * keeps the engines it was given, and one stopped halfway is dropped, so the next gets another; until
 * that one is ready nothing is reloaded, and the wrapper asks again at its next look. */
export function wrapperReload(
    ready: LoadEngines,
    held: LoadedPlugins,
    control: { gate(): { switchedOn(): PinnedSource[] } },
    makeEngines: () => Promise<LoadEngines> = updateEngines,
): (pluginId: string) => PinnedSource[] | null {
    const first = loadedWith.get(held);
    guardNotNull(first, 'a wrapper reloads plugins that loadPlugins loaded');
    const log = (line: string) => console.error(line);
    let spare: LoadEngines | null = ready;
    const makeSpare = async () => {
        try {
            spare = await makeEngines();
        } catch (e) {
            /* Reported: no plugin is read again until the game is launched again. */
            log(`[plugins] no engine for an update: ${e instanceof Error ? e.message : String(e)}`);
        }
    };
    return pluginId => {
        if (!spare) return null;
        const { engine, ...assetEngine } = spare;
        const sources = reloadPlugin(engine, held, pluginId, {
            ...first,
            ...assetEngine,
            log,
            gameFolders: gameFolderRoots(os.homedir(), log),
        });
        const isStopped = [engine, ...Object.values(assetEngine)].some(engineStopped);
        if (sources || isStopped) {
            spare = null;
            /* nothing waits on it: a failure is logged in it, and the wrapper asks again */
            void makeSpare();
        }
        return sources ? control.gate().switchedOn() : null;
    };
}
