import type { GameMemory } from '@mabelguide/sdk/plugin';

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

export type { MemoryRegion, ProcessMemory, SharedMapping } from '../../os/process-memory.js';
import type { MemoryRegion } from '../../os/process-memory.js';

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
    /** Whether the RAM it was found in has not been the game's for some seconds (the game was
     * closed in the emulator, or another loaded): the reader ends the session and looks for the
     * game afresh. A console that can't tell leaves it out, and its session never ends this way. */
    isGone?(): boolean;
}
