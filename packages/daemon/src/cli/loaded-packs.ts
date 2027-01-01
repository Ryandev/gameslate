import type { DaemonPaths } from '../config/daemon-paths.js';
import { localLocationNames } from '../pack/location-names.js';
import { localMissionLabels } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import { packProvidersOf, packSourceOf, type LoadedPlugins } from '../plugins/loader.js';

/** The loaded packs, served with the mission labels extracted on this PC. */
export function packCatalogOf(
    plugins: LoadedPlugins,
    paths: Pick<DaemonPaths, 'localAssetsDir'>,
): PackCatalog {
    return new PackCatalog(
        packSourceOf(plugins),
        plugins.assets.keys(),
        localMissionLabels(paths.localAssetsDir),
        packProvidersOf(plugins.plugins),
    ).useLocationNames(localLocationNames(paths.localAssetsDir, line => console.error(line)));
}

/** A game by its id, or by an alias its plugin's manifest gives it (`oot`). */
export function resolveGame(plugins: LoadedPlugins, name: string) {
    for (const { manifest } of plugins.plugins) {
        const game = manifest.games.find(g => g.id === name || g.aliases?.includes(name));
        if (game) return game;
    }
    return null;
}
