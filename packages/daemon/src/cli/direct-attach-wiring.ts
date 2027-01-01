import os from 'node:os';
import { DirectAttach } from '../attach/direct-attach.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import type { ImageHashes } from '../pack/image-hashes.js';
import type { PluginControl } from '../plugins/control.js';
import type { LoadedPlugins } from '../plugins/loader.js';
import { EnginePluginOpener, type EngineOpenerDeps } from '../plugins/engine-opener.js';
import type { SessionDoor } from '../plugins/plugin-opener.js';
import type { MabelDaemon } from '../server.js';

/* Sources only cover games their manifest lists (the loader refuses others), so a miss is a bug. */
export function gameTitle(plugins: LoadedPlugins['plugins'], gameId: string): string {
    for (const { manifest } of plugins) {
        const game = manifest.games.find(g => g.id === gameId);
        if (game) return game.title;
    }
    throw new Error(`no loaded plugin lists the game ${gameId}`);
}

/** The daemon's look at running games; `control` is read only once the daemon runs. Also makes the
 * one door to a plugin's code (PLUGINLOAD-04): the readers and the daemon's first wrapped state ask
 * it, a page never does (PLUGINLOAD-05). */
export function newDirectAttach(
    daemon: MabelDaemon,
    control: () => PluginControl,
    hashes: ImageHashes,
    wiring: {
        /** the route the loaded sources make their sessions through: bound to the opener here */
        door: SessionDoor;
        log: (line: string) => void;
        onProblem: EngineOpenerDeps['onProblem'];
    },
): { direct: DirectAttach; opener: EnginePluginOpener } {
    const { door, log, onProblem } = wiring;
    const opener = new EnginePluginOpener({
        loaded: () => control().loadedPlugins(),
        log,
        say: (notice, onlyIf) => daemon.reportUnsupported(notice, onlyIf),
        ...(onProblem ? { onProblem } : {}),
    });
    door.bind(opener);
    /* the engines the load looked at the plugins in */
    opener.engineDropped();
    daemon.setPluginOpener(opener);
    const direct = new DirectAttach(daemon, [], {
        opener,
        titleOf: gameId => gameTitle(control().manifests(), gameId),
        blocksProblem: () => control().gate().problem(),
        log,
        hashes,
        steamLibraries: () => gameFolderRoots(os.homedir(), () => {}).steamLibraries,
    });
    return { direct, opener };
}
