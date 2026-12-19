import type { MemoryReader } from '../memory.js';
import type { PeBinaryInfo } from '../pe.js';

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
 * Looking at other processes by pid, as `/proc` allows. Windows has no such view yet: it reads
 * through its own kernel32 reader (`os/windows/`). GameSlate supports Linux and Windows only
 * (decided 2026-12-18, docs/plugin-architecture.md). Each method throws, naming the process, when the kernel's
 * answer isn't one it writes, unless it says otherwise.
 */
export interface OsProcesses {
    /** every process id; throws when the process table can't be listed */
    listPids(): number[];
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

/** Linux has a process table: the type says so, so a caller that holds a `LinuxOs` needs no check. */
export interface LinuxOs {
    id: 'linux';
    processes: OsProcesses;
}

export interface WindowsOs {
    id: 'windows';
    processes: null;
}

export type Os = LinuxOs | WindowsOs;

/** The process view of an OS, or a loud error: the caller needs one this OS doesn't have. */
export function processesOf(os: Os): OsProcesses {
    if (os.id === 'linux') return os.processes;
    throw new Error(`${os.id} has no way to inspect another process`);
}
