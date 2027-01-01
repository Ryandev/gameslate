import path from 'node:path';
import {
    osFor,
    OsUnsupportedError,
    type Os,
    type OsDesktop,
    type OsDirs,
    type OsNetwork,
    type OsProcesses,
} from '@mabelguide/sources';

/*
 * The demo daemon's OS (`yarn demo`, `yarn ui:demo`; OSPROC-15, #181). The demo feeds scripted game
 * state and attaches to no game, so it needs no process's memory; this OS reads none and says so in
 * its name. It is NOT a platform: Mabel supports Linux and Windows only (decided 2026-12-18,
 * docs/os.md), `osFor('darwin')` still throws, and only `tools/demo-daemon-main.ts`, the entry of
 * `dist/mabel-demo.mjs`, gives it to the daemon. The shipped bundle never contains it (OSPROC-16).
 */

const refuse = (operation: string): never => {
    throw new OsUnsupportedError('demo', operation, 'the demo OS reads no process');
};

/* the demo's PC runs no process: its table is empty because there is none to list, and every read
 * that needs a process (its memory, its command line, its files) says it can't */
export const demoProcesses: OsProcesses = {
    list: () => [],
    listPids: () => [],
    emulators: () => [],
    isRunning: () => false,
    parentPid: () => null,
    stat: () => null,
    ownerUid: () => refuse('read the owner of a process'),
    commandLine: () => refuse("read a process's arguments"),
    exePath: () => refuse("read a process's program path"),
    workingDirectory: () => refuse("read a process's working directory"),
    environment: () => refuse("read a process's environment"),
    executableBuildId: () => refuse("read a process's build id"),
    mappedPeExecutables: () => refuse("read a process's mapped images"),
    memoryFile: () => refuse("name a process's memory file"),
    openMemory: () => refuse("open a process's memory"),
    udpSocketTables: () => refuse('read the UDP socket tables'),
};

const demoNetwork: OsNetwork = {
    isLanAddress: adapter => adapter !== 'lo' && !adapter.startsWith('lo'),
    /* the first adapter's address is good enough for a demo */
    defaultRoutes: () => Promise.resolve([]),
    pcOs: 'other',
    findsRunningGames: false,
    /* the demo binds no command port */
    udpPortExposure: () => Promise.resolve('unbound'),
};

const demoDesktop: OsDesktop = {
    platformName: process.platform,
    pageOpener: () => refuse('open a page'),
    directAttach: false,
    waitsForFileInUse: false,
    tray: false,
    uninstallsFromPage: false,
    /* the unit's rule, for the check that plays the unit (ui-check-restart.mjs) */
    startsAgain: (env, pid) => osFor('linux').desktop.startsAgain(env, pid),
    startsAgainWhenKilled: true,
    installFolderOf: () => refuse('find an installer'),
    findInstall: () => ({ install: { kind: 'unsupported' }, uninstaller: null }),
    pathSeparator: '/',
    /* the demo opens no page (pageOpener refuses) */
    hasScreen: () => false,
    elevated: () => false,
};

/* the folders under the home folder, as both real OSes keep them (OSDIR-02); the demo's socket
 * is the one `MABEL_SOCK` names, in the session's own folder */
const demoDirs: OsDirs = {
    configDir: home => path.join(home, '.config', 'mabel'),
    dataDir: home => path.join(home, '.local', 'share', 'mabel'),
    cacheDir: home => path.join(home, '.cache', 'mabel'),
    runtimeDir: env => env.XDG_RUNTIME_DIR ?? null,
    socketPathMaxBytes: 104,
    ipcEndpoint: (_runtimeDir, env) =>
        env.MABEL_SOCK === undefined
            ? { kind: 'none', why: 'the demo OS needs MABEL_SOCK to name its socket' }
            : { kind: 'unix-socket', path: env.MABEL_SOCK },
};

export const demoOs: Os = {
    id: 'demo',
    processes: demoProcesses,
    network: demoNetwork,
    desktop: demoDesktop,
    dirs: demoDirs,
    refusalText: exeName => `${exeName} is not opened: the demo OS reads no process`,
    isFileNamed: (filePath, name) => path.posix.basename(filePath) === name,
    ownReader: 'network-commands',
    bind: () => {},
};
