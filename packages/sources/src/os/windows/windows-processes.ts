import type { MemoryReader } from '../../memory.js';
import {
    OsUnsupportedError,
    type OpenRefused,
    type OsProcesses,
    type ProcessEntry,
} from '../os.js';
import {
    emulatorProcesses,
    ERROR_ACCESS_DENIED,
    ERROR_INVALID_PARAMETER,
    WindowsProcessMemory,
    type Kernel32,
} from './windows-memory.js';
import { guard } from '@gameslate/sdk';

/*
 * Windows' answers to Os.processes (docs/specs/os-processes.md): the process table from a Toolhelp
 * snapshot, which opens none, and a known emulator's memory for reading (WINMEM-02; a PC game's is
 * `windows-game.ts`). What would
 * need another program opened, or a Linux-only table, is refused by name: opening arbitrary
 * processes to read their arguments or environment is more than GameSlate asks of Windows.
 * kernel32 is bound on first use, so asking for the OS costs nothing off Windows.
 */

const refuse = (operation: string, why: string): never => {
    throw new OsUnsupportedError('windows', operation, why);
};

const NEEDS_OPEN =
    "it needs the process opened, and GameSlate opens known emulators' memory, and a listed PC game's after the player's yes through `Os.games` only (WINMEM-02, WINGAME-07)";

/* Windows' codes for why a process won't open, in terms every OS shares */
function refusal(code: number): OpenRefused {
    if (code === ERROR_INVALID_PARAMETER) return { refused: 'gone', code };
    if (code === ERROR_ACCESS_DENIED) return { refused: 'access-denied', code };
    return { refused: 'failed', code };
}

const IMAGE_NEVER_READ =
    "a Windows emulator is read only through its console's search of its memory, never as a program image";

/* An open emulator as the OS-neutral reader. What it has no source for throws, never reads empty. */
function readerOf(mem: WindowsProcessMemory, entry: ProcessEntry): MemoryReader {
    return {
        pid: mem.pid,
        exePath: entry.exeName,
        buildId: null,
        isPie: true,
        moduleBase: 0n,
        symbols: new Map(),
        refreshMappings: () => {},
        isValidRange: () => refuse('isValidRange', IMAGE_NEVER_READ),
        resolveSymbol: () => refuse('resolveSymbol', IMAGE_NEVER_READ),
        read: (address, byteLength) => {
            const bytes = mem.read(address, byteLength);
            return bytes ? Buffer.from(bytes) : null;
        },
        imageRegions: () => refuse('imageRegions', IMAGE_NEVER_READ),
        findModule: () => refuse('findModule', IMAGE_NEVER_READ),
        readableRegions: () => mem.regions().map(({ start, end }) => ({ start, end })),
        sharedReadableRegions: () => mem.regions(),
        running: () => mem.running(),
        close: () => mem.close(),
    };
}

export function createWindowsProcesses(kernel32: () => Kernel32, ownPid: number): OsProcesses {
    const k32 = kernel32;
    const list = (): ProcessEntry[] => k32().listProcesses();
    const entryOf = (pid: number) => list().find(e => e.pid === pid);
    return {
        list,
        listPids: () => list().map(e => e.pid),
        parentPid: pid => entryOf(pid)?.parentPid ?? null,
        isRunning: pid => entryOf(pid) !== undefined,
        emulators: () => emulatorProcesses(k32(), ownPid),
        openMemory: (pid, preferredPePath) => {
            if (preferredPePath !== undefined) {
                return refuse(
                    'openMemory',
                    'a PE path names an image Wine maps into a Linux process',
                );
            }
            guard(pid !== ownPid, "GameSlate's own process is never opened");
            const entry = entryOf(pid);
            /* gone between the list and the open: Windows' own code for it */
            if (!entry) return refusal(ERROR_INVALID_PARAMETER);
            const opened = WindowsProcessMemory.open(k32(), entry);
            return 'refused' in opened ? refusal(opened.refused) : readerOf(opened, entry);
        },
        ownerUid: () => refuse('ownerUid', 'Windows has no user ids, and ' + NEEDS_OPEN),
        exePath: () => refuse('exePath', NEEDS_OPEN),
        commandLine: () => refuse('commandLine', NEEDS_OPEN),
        workingDirectory: () => refuse('workingDirectory', NEEDS_OPEN),
        environment: () => refuse('environment', NEEDS_OPEN),
        stat: () => refuse('stat', 'its start time needs the process opened (WINMEM-02)'),
        executableBuildId: () =>
            refuse('executableBuildId', 'it reads an ELF file, which Windows programs are not'),
        mappedPeExecutables: () =>
            refuse('mappedPeExecutables', 'it finds the PE images Wine maps into a Linux process'),
        memoryFile: () =>
            refuse(
                'memoryFile',
                'Windows has no memory file to hand a worker; it reads through the open handle',
            ),
        udpSocketTables: () =>
            refuse(
                'udpSocketTables',
                "they are Linux's /proc text; Windows' port check runs netstat",
            ),
    };
}
