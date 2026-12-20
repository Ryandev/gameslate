import { cacheDirOf, configDirOf, dataDirOf } from '../home-dirs.js';
import type { OsDirs } from '../os.js';

/** Windows keeps its data where the installer put it (`%USERPROFILE%\.config\gameslate`, ...),
 * has no runtime folder, and listens for no launch wrapper: games are read by the process reader
 * only (WINMEM-12), and a named pipe is not built (docs/specs/os-dirs.md, OSDIR-05). */
export const windowsDirs: OsDirs = {
    configDir: configDirOf,
    dataDir: dataDirOf,
    cacheDir: cacheDirOf,
    runtimeDir: () => null,
    socketPathMaxBytes: null,
    ipcEndpoint: () => ({
        kind: 'none',
        why: 'launch wrappers are Linux only: Windows reads games with the process reader',
    }),
};
