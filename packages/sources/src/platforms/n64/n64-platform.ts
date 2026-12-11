import type { ProcessMemory } from '../common/console-memory.js';
import type { ConsoleImage, Platform } from '../platform.js';
import { n64BuildId, type N64Rom } from './n64.js';
import {
    n64MemoryOf,
    readRomBytes,
    readRomHead,
    romFileFromCommandLine,
    withRamAnchor,
} from './n64-process.js';

/* The Nintendo 64 behind the Platform interface: a ROM file on the emulator's command line
 * (n64-process.ts), its RDRAM found by the game's boot code (n64.ts). */

/** An N64 game an emulator runs: the ROM's header facts, and the file they came from. */
export interface N64Image extends ConsoleImage {
    readonly rom: N64Rom;
}

/** How the platform reads ROM files: replaced in tests. */
export interface N64Files {
    readHead?: (path: string) => Uint8Array | null;
    readBytes?: (path: string, offset: number, length: number) => Uint8Array | null;
}

/* The N64's search sees each mapping as its own, as it always has: collapsing `rw-s` aliases
 * into one RAM (as the PlayStation's mirrors need) would change which copies it weighs, and that
 * is a change for its own commit with the N64 checks (docs/platforms.md). */
const withoutSharedIdentity = (mem: ProcessMemory): ProcessMemory => ({
    regions: () => mem.regions().map(({ start, end }) => ({ start, end })),
    read: (address, byteLength) => mem.read(address, byteLength),
});

function n64Image(rom: N64Rom, path: string, files: Required<N64Files>): N64Image {
    return {
        rom,
        path,
        buildId: n64BuildId(rom),
        withRamAnchor: anchor =>
            n64Image(withRamAnchor(rom, path, anchor, files.readBytes), path, files),
        /* N64 builds are told apart by header code and version alone: no other revision to name */
        unverifiedRevision: () => null,
        attach: (mem, commandLine, search) =>
            n64MemoryOf(withoutSharedIdentity(mem), rom, commandLine, search),
    };
}

/** The Nintendo 64, reading ROM files through `files` (the file system by default). */
export function createN64Platform(files: N64Files = {}): Platform {
    const reads: Required<N64Files> = {
        readHead: files.readHead ?? readRomHead,
        readBytes: files.readBytes ?? readRomBytes,
    };
    return {
        id: 'n64',
        label: 'Nintendo 64',
        launcherHint: "for ChimeraOS's N64 launcher, use ~/.local/bin/n64-gameslate",
        identify: args => {
            const file = romFileFromCommandLine(args, reads.readHead);
            return file ? n64Image(file.rom, file.path, reads) : null;
        },
    };
}

export const n64Platform = createN64Platform();
