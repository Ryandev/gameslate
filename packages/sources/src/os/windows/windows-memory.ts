import type { MemoryRegion, ProcessMemory } from '../../platforms/common/console-memory.js';
import type { OpenRefused, ProcessEntry } from '../os.js';
import { guard } from '@mabelguide/sdk';

/*
 * Reading an emulator's memory on Windows, as /proc/<pid>/mem is read on Linux
 * (docs/specs/windows-memory.md): OpenProcess with read and query rights only, VirtualQueryEx for
 * its regions, ReadProcessMemory for its bytes. Only a process whose executable is a known
 * emulator is ever opened here (WINMEM-02); a listed PC game has its own opener (windows-game.ts,
 * WINGAME-07), after the player's yes. The kernel32 calls come in as parameters (Kernel32), bound
 * through koffi in windows-kernel32.ts, so everything here is tested on Linux with fakes.
 */

/** One region of a process's address space, as VirtualQueryEx describes it. */
export interface RegionInfo {
    base: bigint;
    size: bigint;
    /** MEM_COMMIT, MEM_RESERVE or MEM_FREE */
    state: number;
    /** the PAGE_* protection of its pages */
    protect: number;
    /** MEM_IMAGE, MEM_MAPPED or MEM_PRIVATE: what the pages belong to */
    type: number;
    /** where the allocation this region is part of begins: for an image, its load address */
    allocationBase: bigint;
}

/** The kernel32 calls the reader makes. Handles and addresses are bigints. */
export interface Kernel32 {
    /** every process, from CreateToolhelp32Snapshot and Process32FirstW / NextW */
    listProcesses(): ProcessEntry[];
    /** OpenProcess: the handle, or 0n when it was refused */
    openProcess(access: number, pid: number): bigint;
    /** VirtualQueryEx at `address`: the region holding it, or null past the last one */
    queryRegion(handle: bigint, address: bigint): RegionInfo | null;
    /** ReadProcessMemory into `target`: how many bytes it read (0 when it failed) */
    readMemory(handle: bigint, address: bigint, target: Uint8Array): number;
    /** GetExitCodeProcess: STILL_ACTIVE while it runs, or null when it can't say */
    exitCode(handle: bigint): number | null;
    closeHandle(handle: bigint): void;
    /** QueryFullProcessImageNameW: the full path of the file the process runs, or null when it
     * can't say. Needs only PROCESS_QUERY_LIMITED_INFORMATION (WINGAME-05). */
    imagePath(handle: bigint): string | null;
    /** GetProcessTimes' creation time: the process's start, as a FILETIME, or null when it can't
     * say. Needs only PROCESS_QUERY_LIMITED_INFORMATION (WINGAME-05). */
    startTime(handle: bigint): bigint | null;
    /** GetLastError, for messages */
    lastError(): number;
}

/** The only rights Mabel asks for: read memory, and query its regions and exit code. */
export const PROCESS_VM_READ = 0x0010;
export const PROCESS_QUERY_INFORMATION = 0x0400;
export const READ_ACCESS = PROCESS_VM_READ | PROCESS_QUERY_INFORMATION;

const MEM_COMMIT = 0x1000;
const PAGE_NOACCESS = 0x01;
const PAGE_GUARD = 0x100;
/* PAGE_READONLY, READWRITE, WRITECOPY, EXECUTE_READ, EXECUTE_READWRITE, EXECUTE_WRITECOPY */
const PAGE_READABLE = 0x02 | 0x04 | 0x08 | 0x20 | 0x40 | 0x80;
const STILL_ACTIVE = 259;
/* the end of x64 Windows' user address space: nothing a process maps lies past it */
const USER_SPACE_END = 0x8000_0000_0000n;

/**
 * The emulators Mabel reads, by executable name: no per-emulator code, only which programs
 * may be opened as an emulator (WINMEM-02). RetroArch runs a console's emulator as a core inside itself.
 */
export const EMULATOR_EXECUTABLES: readonly RegExp[] = [
    /^retroarch\.exe$/i,
    /* DuckStation's release builds: duckstation-qt-x64-ReleaseLTCG.exe, and its other front ends */
    /^duckstation-[a-z]+-(x64|arm64)-release(ltcg)?\.exe$/i,
];

export const isEmulatorExecutable = (exeName: string): boolean =>
    EMULATOR_EXECUTABLES.some(name => name.test(exeName));

/** The running processes Mabel may open: known emulators, never itself. */
export function emulatorProcesses(k32: Kernel32, ownPid: number): ProcessEntry[] {
    return k32.listProcesses().filter(p => p.pid !== ownPid && isEmulatorExecutable(p.exeName));
}

/* Readable means committed, not a guard page, and one of the readable protections. */
export function isReadable(region: RegionInfo): boolean {
    return (
        region.state === MEM_COMMIT &&
        (region.protect & (PAGE_GUARD | PAGE_NOACCESS)) === 0 &&
        (region.protect & PAGE_READABLE) !== 0
    );
}

/** Windows refused to open the process, with GetLastError's code. */
export interface OpenFailed {
    refused: number;
}

/** GetLastError's code for a process running with more rights than Mabel (as administrator). */
export const ERROR_ACCESS_DENIED = 5;

/** GetLastError's code for a process that exited before it was opened, and for a query past the
 * end of the address space. */
export const ERROR_INVALID_PARAMETER = 87;

/* Windows' codes for why a process won't open, in terms every OS shares */
export function openRefusal(code: number): OpenRefused {
    if (code === ERROR_INVALID_PARAMETER) return { refused: 'gone', code };
    if (code === ERROR_ACCESS_DENIED) return { refused: 'access-denied', code };
    return { refused: 'failed', code };
}

/** Every region of the process's address space, walked fresh; throws on a failure that would leave
 * a part of it unseen, where a second copy of the game could hide (WINMEM-04). */
export function allRegions(k32: Kernel32, handle: bigint): RegionInfo[] {
    const regions: RegionInfo[] = [];
    for (let at = 0n; at < USER_SPACE_END;) {
        const region = k32.queryRegion(handle, at);
        if (!region) {
            /* past the last region; any other failure would leave the search a part of the memory */
            const code = k32.lastError();
            if (code === ERROR_INVALID_PARAMETER) break;
            throw new Error(`VirtualQueryEx failed at 0x${at.toString(16)} (error ${code})`);
        }
        const end = region.base + region.size;
        /* a region that doesn't move the walk on would loop for ever */
        guard(
            !(end <= at),
            `VirtualQueryEx described 0x${at.toString(16)} as a region ending at 0x${end.toString(16)}`,
        );
        regions.push(region);
        at = end;
    }
    return regions;
}

/** An emulator process's memory on Windows, read through an open handle. */
export class WindowsProcessMemory implements ProcessMemory {
    private handle: bigint | null;

    private constructor(
        private readonly k32: Kernel32,
        readonly pid: number,
        handle: bigint,
    ) {
        this.handle = handle;
    }

    /**
     * Opens `entry` with read and query rights only, when it's a known emulator; when Windows
     * refuses (the emulator runs as administrator, or exited), the error it gave. Throws for any
     * other executable: the caller lists emulators first, so another is a bug, never a process to
     * read.
     */
    static open(k32: Kernel32, entry: ProcessEntry): WindowsProcessMemory | OpenFailed {
        guard(
            isEmulatorExecutable(entry.exeName),
            `${entry.exeName} isn't an emulator Mabel reads`,
        );
        const handle = k32.openProcess(READ_ACCESS, entry.pid);
        if (handle === 0n) return { refused: k32.lastError() };
        return new WindowsProcessMemory(k32, entry.pid, handle);
    }

    /** Every readable region, walked fresh: an emulator maps and frees memory as it runs. */
    regions(): MemoryRegion[] {
        return allRegions(this.k32, this.openHandle())
            .filter(isReadable)
            .map(region => ({ start: region.base, end: region.base + region.size }));
    }

    /** `byteLength` bytes at `address`, or null unless every one was read. */
    read(address: bigint, byteLength: number): Uint8Array | null {
        const handle = this.openHandle();
        if (byteLength <= 0 || address < 0n) return null;
        const target = new Uint8Array(byteLength);
        return this.k32.readMemory(handle, address, target) === byteLength ? target : null;
    }

    /** Whether the process still runs: a handle keeps an exited process's id from being reused,
     * but its memory is gone. */
    running(): boolean {
        const code = this.k32.exitCode(this.openHandle());
        guard(code !== null, () => `GetExitCodeProcess failed (error ${this.k32.lastError()})`);
        return code === STILL_ACTIVE;
    }

    /* A closed handle throws rather than read as empty: a search still running on it would
     * otherwise finish as if the memory held nothing (WINMEM-04). */
    private openHandle(): bigint {
        guard(this.handle !== null, `PID ${this.pid}'s handle is closed`);
        return this.handle;
    }

    close(): void {
        if (this.handle === null) return;
        const handle = this.handle;
        this.handle = null;
        this.k32.closeHandle(handle);
    }
}
