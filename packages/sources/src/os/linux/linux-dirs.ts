import path from 'node:path';
import { cacheDirOf, configDirOf, dataDirOf } from '../home-dirs.js';
import type { OsDirs } from '../os.js';
import { guard } from '@gameslate/sdk';

export const linuxDirs: OsDirs = {
    configDir: configDirOf,
    dataDir: dataDirOf,
    cacheDir: cacheDirOf,
    runtimeDir(env, uid) {
        if (env.XDG_RUNTIME_DIR !== undefined) return env.XDG_RUNTIME_DIR;
        guard(
            uid !== undefined,
            'linux has no user id to name its runtime folder by: set XDG_RUNTIME_DIR',
        );
        return `/run/user/${uid}`;
    },
    socketPathMaxBytes: 108,
    ipcEndpoint(runtimeDir, env) {
        if (env.GAMESLATE_SOCK !== undefined)
            return { kind: 'unix-socket', path: env.GAMESLATE_SOCK };
        if (runtimeDir === null) return { kind: 'none', why: 'linux has no runtime folder' };
        /* in its own folder: the unit hides the rest of the runtime folder (the session bus) */
        return { kind: 'unix-socket', path: path.join(runtimeDir, 'gameslate', 'gameslate.sock') };
    },
};
