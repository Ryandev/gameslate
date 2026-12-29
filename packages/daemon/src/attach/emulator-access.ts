import {
    processesOf,
    processMemoryOf,
    type OpenRefused,
    type Os,
    type ProcessEntry,
    type ProcessMemory,
} from '@gameslate/sources';
import path from 'node:path';
import { guardNotNull } from '@gameslate/sdk';

/* The emulators running on Windows as the reader sees them (process-attach.ts): listed, told apart
 * through the limited query right, and opened for reading (docs/specs/windows-memory.md, WINMEM-02). */

/** An emulator open for reading: its memory, whether it still runs, and its handle's close. */
export interface OpenEmulator extends ProcessMemory {
    readonly pid: number;
    running(): boolean;
    close(): void;
}

/** The running emulators, and opening one (windows-memory.ts; a fake in tests). */
export interface EmulatorAccess {
    list(): ProcessEntry[];
    /** which run of the emulator this is, through the limited query right only: nothing of its
     * memory can be read that way (WINGAME-05's opener) */
    identify(entry: ProcessEntry): { startTime: string; path: string } | OpenRefused;
    open(entry: ProcessEntry): OpenEmulator | OpenRefused;
    /** what the player is told about a refusal that isn't `gone`, in the OS's own words */
    refusalText(entry: ProcessEntry, refusal: OpenRefused): string;
}

/** The emulators the OS's process view lists (known ones only, never this process), opened by
 * id for reading (OSPROC-06). Binds the OS now, so a Windows zip without koffi.node stops GameSlate
 * as it starts the reader, naming the file (WINMEM-09, OSPROC-07), not at a first look that may
 * never come. */
export function osEmulators(os: Os): EmulatorAccess {
    /* bound now, so a zip without koffi.node stops GameSlate as it starts the reader, naming the
     * file (WINMEM-09, OSPROC-07), not at the first look that may never come */
    os.bind();
    const processes = processesOf(os);
    const { games } = os;
    guardNotNull(games, 'an emulator is asked about by its file and start time (SETTINGS-120)');
    return {
        list: () => processes.emulators(),
        identify: entry => {
            const program = games.programs(entry.pid);
            if ('refused' in program) return program;
            program.close();
            /* another program has the id since the list was taken */
            if (path.win32.basename(program.path).toLowerCase() !== entry.exeName.toLowerCase())
                return { refused: 'gone' };
            return { startTime: String(program.startTime), path: program.path };
        },
        refusalText: (entry, refusal) => os.refusalText(entry.exeName, refusal),
        open: entry => {
            const reader = processes.openMemory(entry.pid);
            if ('refused' in reader) return reader;
            return {
                pid: reader.pid,
                ...processMemoryOf(reader),
                running: () => reader.running(),
                close: () => reader.close(),
            };
        },
    };
}
