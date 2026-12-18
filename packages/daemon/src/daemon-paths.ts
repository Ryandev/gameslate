import fs from 'node:fs';
import path from 'node:path';
import { PLUGINS_SUBDIR } from './install/installer.js';

/** Where the daemon (and `gameslate run`, the launch wrapper) finds and keeps its files. */
export interface DaemonPathsFrom {
    env: NodeJS.ProcessEnv;
    home: string;
    uid: number;
    /** `process.platform`: the runtime folder below is systemd's, which only Linux has */
    platform: NodeJS.Platform;
    /** the per-user temporary folder (`os.tmpdir()`), where a system without systemd's runtime
     * folder keeps the socket */
    tmpDir: string;
    /** the folder of the running bundle or `cli.js` */
    here: string;
}

export type DaemonPaths = ReturnType<typeof daemonPaths>;

/**
 * The daemon's folders. Every one it writes is in the systemd unit's ReadWritePaths, and the
 * socket is in its RuntimeDirectory: the unit's sandbox makes the rest read-only and hides the
 * rest of the runtime folder (deploy/gameslate.service, daemon-paths.test.ts).
 */
export function daemonPaths({ env, home, uid, platform, tmpDir, here }: DaemonPathsFrom) {
    /* /run/user/<uid> is systemd's: macOS has none, so the socket goes in the user's temporary
     * folder (private to them there), in a folder the uid names (daemon-paths.test.ts, #41) */
    const runtimeDir =
        env.XDG_RUNTIME_DIR ??
        (platform === 'linux' ? `/run/user/${uid}` : path.join(tmpDir, `gameslate-${uid}`));
    const configDir = path.join(home, '.config', 'gameslate');
    /* Outside the systemd unit (e.g. `gameslate extract-assets` run by hand) the env vars are
     * unset: prefer a source checkout (packages/daemon/dist, or the dist/gameslate.mjs bundle),
     * else the installed ~/.local/share/gameslate layout. */
    const installRoot = path.join(home, '.local', 'share', 'gameslate');
    const firstExisting = (...cands: string[]) => cands.find(c => fs.existsSync(c)) ?? cands[0];
    const webDistDir =
        env.GAMESLATE_WEB_DIR ??
        firstExisting(
            path.resolve(here, '../../web/dist'),
            path.resolve(here, '../packages/web/dist'),
            path.join(installRoot, 'web'),
        );
    /* plugins the player added by URL (install/installer.ts) */
    const installedRoot = env.GAMESLATE_INSTALLED_DIR ?? path.join(installRoot, 'installed');
    /* presets built with the core, then the player's own installs (later folders win) */
    const pluginDirs = [
        path.resolve(here, 'plugins'),
        path.resolve(here, '../../../dist/plugins'),
        path.join(installRoot, 'plugins'),
        path.join(installedRoot, PLUGINS_SUBDIR),
        ...(env.GAMESLATE_PLUGINS_DIR ? [env.GAMESLATE_PLUGINS_DIR] : []),
    ].filter((d, i, all) => all.indexOf(d) === i);
    const localAssetsDir = env.GAMESLATE_LOCAL_ASSETS_DIR ?? path.join(installRoot, 'local-assets');
    /* files plugins declare as downloads, fetched for asset jobs, named by their sha256 */
    const downloadsDir = path.join(installRoot, 'downloads');
    /* the sha1s of game images emulators ran, so a relaunch doesn't hash them again: a cache,
     * and outside installRoot, which the unit keeps read-only (the code the wrappers run) */
    const imageHashesFile = path.join(home, '.cache', 'gameslate', 'image-hashes.json');
    return {
        imageHashesFile,
        port: Number(env.GAMESLATE_PORT ?? 4310),
        configDir,
        /* in its own folder: the unit hides the rest of the runtime folder (the session bus) */
        ipcSocketPath: env.GAMESLATE_SOCK ?? path.join(runtimeDir, 'gameslate', 'gameslate.sock'),
        webDistDir,
        localAssetsDir,
        downloadsDir,
        pluginDirs,
        installedRoot,
    };
}
