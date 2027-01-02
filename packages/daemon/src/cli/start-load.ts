import os from 'node:os';
import type { EarlyLaunch } from '../attach/early-launch.js';
import type { DaemonPaths } from '../config/daemon-paths.js';
import { gameFolderRoots, refreshKnownFolders } from '../game-folders/game-folders.js';
import { hiddenAtStart } from '../install/install-start.js';
import { readInstallState } from '../install/install-state.js';
import { KNOWN_PLUGINS } from '../install/known-plugins.js';
import { withdrawnLoad } from '../install/withdrawn.js';
import { loadPlugins, type LoadedPlugins, type LoadOptions } from '../plugins/loader.js';
import type { SessionDoor } from '../plugins/plugin-opener.js';
import type { problemsFor } from '../problems/daemon-problems.js';
import { devLoad, type DevWindows } from './dev-windows.js';
import { pluginLogFor } from './plugin-log.js';

/** The daemon's and a launch wrapper's sessions are made in sandboxes their opener opens (PLUGINLOAD-14);
 * an extraction makes none. */
export const routeOf = (
    sub: string,
    door: SessionDoor,
): Pick<LoadOptions, 'route' | 'gamesOpenHere'> => {
    if (sub === 'extract-assets') return {};
    return { route: door, ...(sub === 'run' ? { gamesOpenHere: true } : {}) };
};

/** The presets the player hid, from the install record. A damaged record hides none here; the
 * daemon's cog reports it (PluginInstaller.damaged). */
function savedHidden(paths: DaemonPaths): ReadonlySet<string> {
    try {
        return new Set(readInstallState(paths.installedRoot).hidden);
    } catch (e) {
        /* Recovered: unreadable install state hides no presets here; the installer reports it as
         * damaged and refuses changes, so the daemon still starts */
        console.error(`[plugins] ${e instanceof Error ? e.message : String(e)}`);
        return new Set();
    }
}

/** The copies the index takes back, from the install record (PLUGINS-99). A damaged record takes
 * none back here; the daemon's cog reports it (PluginInstaller.damaged). */
function withdrawnAtStart(paths: DaemonPaths): NonNullable<LoadOptions['isWithdrawn']> {
    try {
        return withdrawnLoad(
            readInstallState(paths.installedRoot),
            paths.installedRoot,
            KNOWN_PLUGINS,
        );
    } catch (e) {
        /* Recovered: unreadable install state takes none back here, as savedHidden does */
        console.error(`[plugins] ${e instanceof Error ? e.message : String(e)}`);
        return () => false;
    }
}

/* this PC's game folders as Mabel starts: on Windows, once Windows has said where the
 * player's own files are, before any folder is judged (FILES-19). The launch wrapper builds
 * nothing and starts with every game, so it doesn't wait for Windows. */
async function startingFolders(sub: string) {
    if (sub !== 'run') await refreshKnownFolders();
    return gameFolderRoots(os.homedir(), line => console.error(line));
}

export interface StartLoad {
    sub: string;
    paths: DaemonPaths;
    door: SessionDoor;
    problems: ReturnType<typeof problemsFor>;
    dev: DevWindows | undefined;
    version: string;
    /** a `run` begun before the load: the load stops once its game has ended (PLUGINLOAD-54) */
    early?: EarlyLaunch | null;
}

/** What `mabel run` goes on with once the plugins are loaded. */
export interface RunStart {
    problems: ReturnType<typeof problemsFor>;
    door: SessionDoor;
    early: EarlyLaunch | null;
}

/** The plugins as the command starts, with their failures going where the command keeps them. */
export async function loadAtStart(start: StartLoad): Promise<LoadedPlugins> {
    const { sub, paths, door, problems, dev, early } = start;
    return loadPlugins(paths.pluginDirs, {
        ...routeOf(sub, door),
        coreVersion: start.version,
        log: pluginLogFor(sub, line => console.error(line)),
        onProblem: problems.add,
        isHidden: await hiddenAtStart(sub, paths, savedHidden(paths)),
        isWithdrawn: withdrawnAtStart(paths),
        gameFolders: await startingFolders(sub),
        ...(early ? { stopped: () => early.hasEnded() } : {}),
        ...devLoad(dev),
    });
}
