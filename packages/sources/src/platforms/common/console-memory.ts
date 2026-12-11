import type { GameMemory } from '@gameslate/sdk/plugin';

/*
 * What every console shim works with: the emulator process's memory as regions and reads, the
 * code it searches that memory for, and the console's RAM as a plugin reads it.
 */

/** Enough of a game's code to be unique in an emulator's memory: the length of every anchor. */
export const SIGNATURE_BYTES = 64;

/** Where a `rw-s` mapping's bytes live: its backing file (`dev:inode`) and the byte offset into it. */
export interface SharedMapping {
    id: string;
    fileOffset: bigint;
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
