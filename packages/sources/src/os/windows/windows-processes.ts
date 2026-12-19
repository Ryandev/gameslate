import { OsUnsupportedError, type OsProcesses, type ProcessEntry } from '../os.js';
import { ERROR_INVALID_PARAMETER, WindowsProcessMemory, type Kernel32 } from './windows-memory.js';

/*
 * Windows' answers to Os.processes (docs/specs/os-processes.md): the process table from a Toolhelp
 * snapshot, which opens none, and a known emulator's memory for reading (WINMEM-02). What would
 * need another program opened, or a Linux-only table, is refused by name: opening arbitrary
 * processes to read their arguments or environment is more than GameSlate asks of Windows.
 * kernel32 is bound on first use, so asking for the OS costs nothing off Windows.
 */

const refuse = (operation: string, why: string): never => {
    throw new OsUnsupportedError('windows', operation, why);
};

const NEEDS_OPEN =
    "it needs the process opened, and GameSlate opens known emulators' memory only (WINMEM-02)";

export function createWindowsProcesses(kernel32: () => Kernel32, ownPid: number): OsProcesses {
    let bound: Kernel32 | null = null;
    const k32 = (): Kernel32 => (bound ??= kernel32());
    const list = (): ProcessEntry[] => k32().listProcesses();
    const entryOf = (pid: number) => list().find(e => e.pid === pid);
    return {
        list,
        listPids: () => list().map(e => e.pid),
        parentPid: pid => entryOf(pid)?.parentPid ?? null,
        isRunning: pid => entryOf(pid) !== undefined,
        openProcessMemory: pid => {
            if (pid === ownPid) throw new Error("GameSlate's own process is never opened");
            const entry = entryOf(pid);
            /* gone between the list and the open: Windows' own code for it */
            if (!entry) return { refused: ERROR_INVALID_PARAMETER };
            return WindowsProcessMemory.open(k32(), entry);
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
        openMemory: () =>
            refuse(
                'openMemory',
                'Windows reads a process through openProcessMemory, with no symbol reader',
            ),
        udpSocketTables: () =>
            refuse(
                'udpSocketTables',
                "they are Linux's /proc text; Windows' port check runs netstat",
            ),
    };
}
