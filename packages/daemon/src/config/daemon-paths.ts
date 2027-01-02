import fs from 'node:fs';
import path from 'node:path';
import type { OsDirs } from '@mabelguide/sources';
import { socketPathProblem } from '../ipc-server.js';
import { PLUGINS_SUBDIR } from '../install/installer.js';
import { WANTED_FILE } from '../install/wanted-file.js';
import { UPDATES_START_OFF_FILE } from './updates-start.js';

/** Where the daemon (and `mabel run`, the launch wrapper) finds and keeps its files. */
export interface DaemonPathsFrom {
    env: NodeJS.ProcessEnv;
    home: string;
    /** the user id, where the OS has one (not Windows) */
    uid: number | undefined;
    /** the current OS's folders and endpoint (`currentOs().dirs`) */
    dirs: OsDirs;
    /** the folder of the running bundle (`dist/`: scripts/bundle-daemon.mjs, the only way the daemon runs) */
    here: string;
}

export type DaemonPaths = ReturnType<typeof daemonPaths>;

/**
 * The daemon's folders. Every one it writes is in the systemd unit's ReadWritePaths, and the
 * socket is in its RuntimeDirectory: the unit's sandbox makes the rest read-only and hides the
 * rest of the runtime folder (deploy/mabel.service, daemon-paths.test.ts).
 */
export function daemonPaths({ env, home, uid, dirs, here }: DaemonPathsFrom) {
    /* the runtime folder (systemd's /run/user/<uid>) and the socket in it are the OS's to name:
     * the daemon names no OS (docs/specs/os-dirs.md) */
    const ipcEndpoint = dirs.ipcEndpoint(dirs.runtimeDir(env, uid), env);
    const configDir = dirs.configDir(home);
    /* Outside the systemd unit (e.g. `mabel extract-assets` run by hand) the env vars are
     * unset: prefer a source checkout (the dist/mabel.mjs bundle),
     * else the installed ~/.local/share/mabel layout. */
    const installRoot = dirs.dataDir(home);
    const firstExisting = (first: string, ...more: string[]) =>
        [first, ...more].find(c => fs.existsSync(c)) ?? first;
    const webDistDir =
        env.MABEL_WEB_DIR ??
        firstExisting(path.resolve(here, '../packages/web/dist'), path.join(installRoot, 'web'));
    /* plugins the player added by URL (install/installer.ts) */
    const installedRoot = env.MABEL_INSTALLED_DIR ?? path.join(installRoot, 'installed');
    /* the data folder's plugins (a developer's deploy, or an older install's), then the player's
     * own installs (later folders win). The bundle holds none (PLUGINS-70): a developer running
     * `dist/` sets MABEL_PLUGINS_DIR. */
    const keptPluginsDir = path.join(installRoot, 'plugins');
    const pluginDirs = [
        keptPluginsDir,
        path.join(installedRoot, PLUGINS_SUBDIR),
        ...(env.MABEL_PLUGINS_DIR ? [env.MABEL_PLUGINS_DIR] : []),
    ].filter((d, i, all) => all.indexOf(d) === i);
    const localAssetsDir = env.MABEL_LOCAL_ASSETS_DIR ?? path.join(installRoot, 'local-assets');
    /* files plugins declare as downloads, fetched for asset jobs, named by their sha256 */
    const downloadsDir = path.join(installRoot, 'downloads');
    /* the sha1s of game images emulators ran, so a relaunch doesn't hash them again: a cache,
     * and outside installRoot, which the unit keeps read-only (the code the wrappers run) */
    const imageHashesFile = path.join(dirs.cacheDir(home), 'image-hashes.json');
    return {
        imageHashesFile,
        port: Number(env.MABEL_PORT ?? 4310),
        configDir,
        ipcEndpoint,
        /* why the socket can't be listened on (a path past the OS's limit), or null: said at start */
        ipcPathProblem:
            ipcEndpoint.kind === 'unix-socket' && dirs.socketPathMaxBytes !== null
                ? socketPathProblem(ipcEndpoint.path, dirs.socketPathMaxBytes)
                : null,
        /* what the server listens on: null where the OS has no endpoint */
        ipcSocketPath: ipcEndpoint.kind === 'unix-socket' ? ipcEndpoint.path : null,
        webDistDir,
        localAssetsDir,
        downloadsDir,
        pluginDirs,
        /* the data folder's plugins, read-only under the unit: what an update keeps (PLUGINS-92) */
        keptPluginsDir,
        /* what the plugin installer is given: its own folder and the kept one beside the data's */
        installerFolders: { root: installedRoot, keptDir: keptPluginsDir },
        installedRoot,
        /* the installer's choice of plugins (PLUGINS-05, 61): beside the install's top folder, which
         * the Windows launcher names (outside app\, which an update replaces); in the data folder
         * on Linux (PLUGINS-80) */
        wantedFile: path.join(env.MABEL_APP_DIR ?? installRoot, WANTED_FILE),
        /* the installer's "automatic updates start off" (LINUXINSTALL-73), beside it */
        updatesStartOffFile: path.join(env.MABEL_APP_DIR ?? installRoot, UPDATES_START_OFF_FILE),
        /* an install with an updater of its own beside it (LINUXINSTALL-74): what shows that it is one,
         * the folder that updater writes and Mabel only reads, and where Mabel leaves a request */
        ownUpdater: {
            versionFile: path.join(installRoot, '.mabel-version'),
            unitFile: path.join(home, '.config/systemd/user/mabel-update.path'),
            updateDir: path.join(installRoot, 'update'),
            requestDir: ipcEndpoint.kind === 'unix-socket' ? path.dirname(ipcEndpoint.path) : null,
        },
    };
}
