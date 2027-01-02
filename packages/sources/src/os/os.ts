import type { MemoryReader } from '../memory.js';
import type { UninstallInstall } from '@mabelguide/sdk';
import type { PeBinaryInfo } from '../pe.js';
import type { GameOpener } from './windows/windows-game.js';
import type { ProgramOpener } from './windows/windows-program.js';

/*
 * Everything in the core that is one operating system's own: how another process is listed and
 * read, where the kernel keeps its tables. One folder per OS beside this file (`linux/`,
 * `windows/`), each building an `Os`; the daemon asks `currentOs()` once and never names
 * an OS (docs/os.md). Consoles (`platforms/`) sit on top: they ask for a process's memory and
 * never touch `/proc` themselves.
 */

/** `demo` is the demo daemon's own, which reads no process (`tools/demo-os.ts`, OSPROC-15). */
export type OsId = 'linux' | 'windows' | 'demo';

/** The two systems Mabel reads on, as values, for the daemon to say a game's systems without
 * naming an OS itself (SETTINGS-887; the daemon's lint refuses the literals). */
export const READ_ON = { windows: 'windows', linux: 'linux' } as const satisfies Record<
    string,
    OsId
>;
export type ReadOn = (typeof READ_ON)[keyof typeof READ_ON];

/** A PE `.exe` mapped into a process (Wine and Proton run a game's Windows executable this way),
 * with where its `MZ` header sits. */
export interface MappedPeExecutable {
    exePath: string;
    moduleBase: bigint;
    pe: PeBinaryInfo;
}

/** What descent from a launch wrapper needs of a process. */
export interface ProcStat {
    ppid: number;
    /** the kernel's start time of the process, to tell a reused pid from the one meant */
    startTime: string;
}

/**
 * Looking at other processes by pid. Each OS answers what it can: Linux everything through
 * `/proc`, Windows the process table, a known emulator's memory (kernel32, WINMEM-02) and, through
 * `Os.games`, a listed PC game's after the player's yes (WINGAME-05). What an
 * OS can't answer throws `OsUnsupportedError` (docs/specs/os-processes.md). Mabel supports
 * Linux and Windows only (decided 2026-12-18, docs/plugin-architecture.md). Each method throws,
 * naming the process, when the kernel's answer isn't one it writes, unless it says otherwise.
 */
export interface OsProcesses {
    /** every process, from the OS's own table; opens none; throws when it can't be listed */
    list(): ProcessEntry[];
    /** every process id; throws when the process table can't be listed */
    listPids(): number[];
    /** the running programs Mabel may open as emulators, by the OS's own rule and never this
     * process: Windows by executable name (WINMEM-02); Linux has none (it finds an emulator by
     * its command line, in the platform's identify) */
    emulators(): ProcessEntry[];
    /** the user id that owns the process; throws when it is gone */
    ownerUid(pid: number): number;
    isRunning(pid: number): boolean;
    /** a process's arguments; empty when it has none or is already gone */
    commandLine(pid: number): string[];
    /** the program file a process runs; throws when it is gone */
    exePath(pid: number): string;
    /** the process's working directory; throws when it is gone */
    workingDirectory(pid: number): string;
    /** its environment as NUL-separated `NAME=value`s; throws when it can't be read */
    environment(pid: number): string;
    /** parent and start time; null once the process is gone; throws on a record the kernel
     * wouldn't write, because descent can't be guessed */
    stat(pid: number): ProcStat | null;
    /** the parent, or null when the process is gone or unreadable (a scan skips it) */
    parentPid(pid: number): number | null;
    /** the process's program's build id; null for a program of a kind it can't identify */
    executableBuildId(pid: number): string | null;
    /** PE `.exe` images mapped into the process; throws when its mappings can't be read */
    mappedPeExecutables(pid: number): MappedPeExecutable[];
    /** the file a worker reads the process's memory from */
    memoryFile(pid: number): string;
    /** a reader over the process's memory (its own program, or the PE a Wine process maps:
     * `preferredPePath`), or why the OS refused. Windows opens a known emulator for reading only
     * (WINMEM-02) and throws for any other program; what its reader has no source for (an
     * image's symbols) throws `OsUnsupportedError` too. */
    openMemory(pid: number, preferredPePath?: string): MemoryReader | OpenRefused;
    /** the kernel's text tables of UDP sockets (IPv4 first, then IPv6 where there is one) */
    udpSocketTables(): string[];
}

/** A process as the OS's own table lists it: no process is opened to list it. */
export interface ProcessEntry {
    pid: number;
    /** the process that started it; 0 or a process no longer there when its parent has exited */
    parentPid: number;
    /** the program's file name ("retroarch.exe", "retroarch"), never its path. On Linux a name
     * from `comm` (cut to 15 characters) when the link can't be read (another user's process). */
    exeName: string;
}

/** The OS refused to open the process: why, in terms every OS shares, and its own error code. */
export interface OpenRefused {
    refused: 'gone' | 'access-denied' | 'failed';
    /** the OS's own code for it (Windows' GetLastError), when it gave one */
    code?: number;
}

/** An OS can't answer a question about a process: said, never answered with nothing, because
 * "no arguments" or "no environment" would be taken for the process's own (fail-loud.md). */
export class OsUnsupportedError extends Error {
    constructor(
        readonly os: OsId,
        readonly operation: string,
        why: string,
    ) {
        super(`${os} can't ${operation}: ${why}`);
        this.name = 'OsUnsupportedError';
    }
}

/** Where the RetroArch command port is bound: beyond this machine, to this machine only, or
 * nowhere (NETCMD-18). */
export type PortExposure = 'network' | 'loopback' | 'unbound';

/** An adapter this machine reaches the outside through: the OS's route table names it by its name
 * (Linux) or by its address (Windows). */
export type DefaultRoute = { by: 'adapter'; name: string } | { by: 'address'; address: string };

/** What differs per OS about the network (docs/specs/os-network.md). */
export interface OsNetwork {
    /** whether a phone on the Wi-Fi may be given this adapter's address as the PC's: Windows
     * leaves out its virtual, VPN and link-local ones (WINDOWS-13), Linux its loopback, bridges
     * and tunnels (the caller has already left out internal and non-IPv4 addresses) */
    isLanAddress(adapter: string, address: string): boolean;
    /** the adapters that hold a default route now, the one the OS prefers first (OSNET-07): the one a
     * phone's router is on, among several. Linux reads the kernel's table, Windows asks its own
     * netstat by full path; rejects when it can't be read */
    defaultRoutes(): Promise<DefaultRoute[]>;
    /** what the PC tells the page it is (the sdk's `NetworkAccessResponse.pcOs`, which the page
     * shows its Windows note by) */
    pcOs: 'windows' | 'other';
    /** whether a game here is found running, not launched through Mabel (Windows): the words
     * of a program's permission and of the no-game page follow it (SETTINGS-173, OSNET-06) */
    findsRunningGames: boolean;
    /** where UDP `port` is bound on this machine now: Linux reads the kernel's tables, Windows
     * asks its own netstat by full path; rejects when it can't be read */
    udpPortExposure(port: number): Promise<PortExposure>;
}

/** One `unins<NNN>.dat` in an install folder: the start of it, and the `.exe` beside it. */
export interface UninstallRecord {
    exe: string;
    head: Buffer;
}

/** What `recordInstalledVersion` did: `not-installed` is a folder or an entry that isn't the
 * installer's (a zip's Mabel, another copy's), which is left alone. */
export type VersionRecord = 'written' | 'already' | 'not-installed' | 'unsupported';

/** What differs per OS about the desktop: opening a page, scanning for games, the tray, the
 * uninstaller (docs/specs/os-desktop.md). */
export interface OsDesktop {
    /** the OS's name as Node and the problem reports give it (`process.platform`) */
    platformName: NodeJS.Platform;
    /** the program that opens a page in the browser (Windows' explorer.exe by its full path,
     * Linux's xdg-open); throws when the OS can't say where it is */
    pageOpener(env: NodeJS.ProcessEnv): string;
    /** whether the daemon scans for running games itself, by their command lines (NETCMD-16):
     * Linux's `/proc` only */
    directAttach: boolean;
    /** whether a refusal to replace a file ("operation not permitted", "access denied", "busy")
     * means it is open for the moment and free again soon (Windows, while a page is sent it);
     * elsewhere it is a real refusal */
    waitsForFileInUse: boolean;
    /** whether a tray icon can be shown (the tester's Windows build, TRAY-) */
    tray: boolean;
    /** whether the page can run Mabel's uninstaller (Windows' Inno one, UNINSTALL-) */
    uninstallsFromPage: boolean;
    /** the folder Mabel was put in, from the running program's path (Windows: the
     * `<folder>\\app\\Mabel.exe` of the installer's and the zip's), or null when it isn't a
     * bundle there. Only asked where `uninstallsFromPage`: another OS throws. */
    installFolderOf(execPath: string): string | null;
    /** how the running Mabel was put on the PC, and the uninstaller to run (UNINSTALL-03, 09):
     * Windows reads Inno's records in the install folder; an OS with no uninstaller from the page
     * says `unsupported` and reads nothing. Throws when the records are ambiguous or unreadable. */
    findInstall(execPath: string): { install: UninstallInstall; uninstaller: string | null };
    /** after an update's first start is confirmed, puts the running version where the OS lists
     * installed apps (Windows' Apps list, which Setup wrote once, UPDATES-37). `unsupported`:
     * this OS has no such list, or the PC can't say where its tool is. Throws when the records are
     * ambiguous or the write is refused. */
    recordInstalledVersion(opts: {
        installFolder: string;
        version: string;
        env: NodeJS.ProcessEnv;
    }): Promise<VersionRecord>;
    /** the separator a path is shown with */
    pathSeparator: '/' | '\\';
    /** whether this session has a screen a browser could open on, from its environment: not an
     * SSH session (`ssh -X` would show the page on the SSH client's screen), on Linux a
     * `DISPLAY` or `WAYLAND_DISPLAY`, and not gaming mode (PAIRING-52) */
    hasScreen(env: NodeJS.ProcessEnv): boolean;
    /** whether Mabel runs with more rights than the player's own session (root, `sudo`,
     * `pkexec`; a Windows administrator's elevated token): an opener would open a page the
     * player's account never loads (PAIRING-58) */
    elevated(env: NodeJS.ProcessEnv): boolean;
}

/** Where wrappers reach the daemon: a Unix socket's path, or nothing, said with why (a Windows
 * named pipe is not built: docs/specs/os-dirs.md, OSDIR-05). */
export type IpcEndpoint = { kind: 'unix-socket'; path: string } | { kind: 'none'; why: string };

/** Where the daemon keeps its files and listens for launch wrappers, per OS
 * (docs/specs/os-dirs.md). */
export interface OsDirs {
    /** the folders under the home folder: the same list on both OSes (OSDIR-02) */
    configDir(home: string): string;
    dataDir(home: string): string;
    cacheDir(home: string): string;
    /** the folder for what lives only while the daemon runs: `$XDG_RUNTIME_DIR` or
     * `/run/user/<uid>` on Linux; null where the OS has none (Windows). Throws when it needs a
     * uid and has none: a uid is never made up. */
    runtimeDir(env: NodeJS.ProcessEnv, uid: number | undefined): string | null;
    /** the longest a socket's path may be, its terminating NUL included (OSDIR-06); null where
     * the endpoint is no socket */
    socketPathMaxBytes: number | null;
    /** where wrappers reach the daemon, given its runtime folder (null: none) */
    ipcEndpoint(runtimeDir: string | null, env: NodeJS.ProcessEnv): IpcEndpoint;
}

/** How a PC game on Windows is identified and then read (docs/specs/windows-games.md): the two
 * narrow openers, with kernel32 behind them where the daemon can't reach it (OSPROC-06). */
export interface PcGameAccess {
    /** opens a process by id with the limited query right only: for identifying it (WINGAME-05) */
    programs: ProgramOpener;
    /** opens one agreed run for reading (WINGAME-07) */
    games: GameOpener;
}

export interface Os {
    id: OsId;
    processes: OsProcesses;
    network: OsNetwork;
    desktop: OsDesktop;
    dirs: OsDirs;
    /** what the player is told when the OS refused to open an emulator for reading (WINMEM-07): the
     * refusal's cause is the OS's own, so the wording is too; `gone` is never said */
    refusalText(exeName: string, refusal: OpenRefused): string;
    /** whether `filePath` names the file `name`, in the OS's own rules: Windows ignores letter case and
     * splits a path on both separators; Linux compares exactly, on a slash (SETTINGS-120) */
    isFileNamed(filePath: string, name: string): boolean;
    /** Mabel's command as this system's player types it in a terminal, as copied: its folder isn't on a
     * fresh install's PATH, so Linux says the install's full path and Windows the program it runs as,
     * quoted (LINUXINSTALL-80) */
    mabelCommand(): string;
    /** how the daemon reads the game disc the player named (WINMEM-12) */
    ownReader: 'process-memory' | 'network-commands';
    /** reading PC games by their own program: Windows only, and only after the player's yes */
    games?: PcGameAccess;
    /** binds what the OS needs to answer, now: throws, naming what's missing, when it can't.
     * Windows loads kernel32 through koffi.node (WINMEM-09); Linux needs nothing. */
    bind(): void;
}

/** The process view of an OS. */
export const processesOf = (os: Os): OsProcesses => os.processes;

/** The processes whose program the test accepts, by the OS's own table. */
export function findProcesses(
    processes: OsProcesses,
    accepts: (entry: ProcessEntry) => boolean,
): ProcessEntry[] {
    return processes.list().filter(accepts);
}

/** The processes a process started, from the OS's own table. */
export function childrenOf(processes: OsProcesses, pid: number): ProcessEntry[] {
    return processes.list().filter(entry => entry.parentPid === pid);
}
