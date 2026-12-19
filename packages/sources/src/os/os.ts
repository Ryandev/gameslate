import type { MemoryReader } from '../memory.js';
import type { PeBinaryInfo } from '../pe.js';
import type { ProcessMemory } from './process-memory.js';

/*
 * Everything in the core that is one operating system's own: how another process is listed and
 * read, where the kernel keeps its tables. One folder per OS beside this file (`linux/`,
 * `windows/`), each building an `Os`; the daemon asks `currentOs()` once and never names
 * an OS (docs/os.md). Consoles (`platforms/`) sit on top: they ask for a process's memory and
 * never touch `/proc` themselves.
 */

export type OsId = 'linux' | 'windows';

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
 * `/proc`, Windows the process table and a known emulator's memory (kernel32, WINMEM-02). What an
 * OS can't answer throws `OsUnsupportedError` (docs/specs/os-processes.md). GameSlate supports
 * Linux and Windows only (decided 2026-12-18, docs/plugin-architecture.md). Each method throws,
 * naming the process, when the kernel's answer isn't one it writes, unless it says otherwise.
 */
export interface OsProcesses {
    /** every process, from the OS's own table; opens none; throws when it can't be listed */
    list(): ProcessEntry[];
    /** every process id; throws when the process table can't be listed */
    listPids(): number[];
    /** a known emulator's memory for reading only, or the OS's refusal; throws for any other
     * program (Windows, WINMEM-02) */
    openProcessMemory(pid: number): OpenedProcessMemory | OpenRefused;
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
     * `preferredPePath`); null when it can't be read (gone, or not ours) */
    openMemory(pid: number, preferredPePath?: string): MemoryReader | null;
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

/** The OS refused to open the process, with its error code (Windows' GetLastError). */
export interface OpenRefused {
    refused: number;
}

/** A process's memory as a console's RAM search reads it, and how to let go of it. */
export interface OpenedProcessMemory extends ProcessMemory {
    readonly pid: number;
    /** whether the process still runs */
    running(): boolean;
    close(): void;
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

export interface Os {
    id: OsId;
    processes: OsProcesses;
    /** how the daemon reads the game disc the player named (WINMEM-12) */
    ownReader: 'process-memory' | 'network-commands';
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
