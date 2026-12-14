import type { GameMemory } from '@gameslate/sdk/plugin';

/*
 * What every console shim works with: the emulator process's memory as regions and reads, the
 * code it searches that memory for, and the console's RAM as a plugin reads it.
 */

/** Enough of a game's code to be unique in an emulator's memory: how long the anchors each console
 * takes from a game's image are (a search takes a needle of any length). */
export const SIGNATURE_BYTES = 64;

/**
 * Whether a needle can say where a game's code is: one word repeated (zeroed padding, a filled
 * table) is all over an emulator's memory. Vagrant Story's boot EXE is zeros 4 KB in, and the
 * search for them through mednafen_psx_hw's mappings ran the launch wrapper out of heap
 * (2026-12-12).
 */
export function isDistinctive(needle: Uint8Array): boolean {
    return needle.some((b, i) => b !== needle[i % 4]);
}

/** Where a `rw-s` mapping's bytes live: its backing file (`dev:inode`) and the byte offset into it. */
export interface SharedMapping {
    id: string;
    fileOffset: bigint;
    /** the backing file as /proc/<pid>/maps names it (`/dev/shm/<name> (deleted)`), for an
     * emulator that names its RAM's file */
    path?: string;
}

/** A readable memory region of a process, with its shared-mapping identity when mapped `rw-s`,
 * so hardware RAM mirrors mapped several times from one `memfd` are recognised as one RAM rather
 * than several copies. */
export interface MemoryRegion {
    start: bigint;
    end: bigint;
    shared?: SharedMapping;
}

/** What a console RAM search needs from a process: its readable regions and reads. */
export interface ProcessMemory {
    regions(): MemoryRegion[];
    read(address: bigint, byteLength: number): Uint8Array | null;
    /** Reads the process's mappings again, for an emulator that maps guest memory as the game
     * allocates it: regions() and read() see only the mappings of the last read. Absent where
     * the mappings can't change (a test's fake). */
    refreshMappings?(): void;
}

/** Code from the game's image to search the emulator for, as the emulator stores it. */
export interface RamAnchor {
    needle: Uint8Array;
    /** where it sits past the start of the console's RAM */
    ramOffset: number;
    /** where it is in the image (a cached copy of the image has its header that far before it) */
    romOffset: number;
}

/** Where the game's code was found in the emulator's memory, and the region it was in. */
export interface BootCodeHit {
    at: bigint;
    region: MemoryRegion;
}

/** An emulated console's RAM as a plugin reads it, and the byte order its values are in. */
export interface ConsoleMemory extends GameMemory {
    readonly byteOrder: 'big' | 'little';
}
