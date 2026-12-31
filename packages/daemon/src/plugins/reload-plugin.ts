import os from 'node:os';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import type { PinnedSource } from '../config/build-pins.js';
import { readPluginManifest } from '@mabelguide/sdk/host';
import { loadSafely, partOf, type LoadedPlugins, type LoadOptions } from './loader.js';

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
    const candidate = { manifest: read.manifest, dir: old.dir };
    const loaded = loadSafely(quickJs, candidate, opts);
    if (typeof loaded === 'string') {
        opts.log(`[plugins] ${pluginId} not reloaded: ${loaded}`);
        return null;
    }
    const part = partOf(candidate, loaded, opts.known);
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

/** The wrapper's `reload` (`WrapperReading`): the plugin read again from its folder, and the
 * sources the wrapper may read now (what `switchedOn` says), or null when nothing was replaced. */
export function wrapperReload(
    quickJs: QuickJSWASMModule,
    held: LoadedPlugins,
    coreVersion: string,
    control: { gate(): { switchedOn(): PinnedSource[] } },
): (pluginId: string) => PinnedSource[] | null {
    const log = (line: string) => console.error(line);
    return pluginId =>
        reloadPlugin(quickJs, held, pluginId, {
            coreVersion,
            log,
            gameFolders: gameFolderRoots(os.homedir(), log),
        })
            ? control.gate().switchedOn()
            : null;
}
