import { SNES_HEADER_ADDRESS } from './snes-rom.js';
import type { ProcessMemory } from '../common/console-memory.js';

/*
 * Snes9x's own table of the console's address space: a pointer for each of the 4,096 blocks of
 * 4 KB, such that pointer + the 16-bit address is the byte.
 */

export const POINTER_BYTES = 8;
/* the table's entries, a block of 4 KB each */
const MAP_BLOCKS = 0x1000;
export const TABLE_BYTES = MAP_BLOCKS * POINTER_BYTES;
export const BLOCKS_PER_BANK = 16;
export const BANK_BYTES = 0x10000n;
/* 00:8000, the first block of the cartridge in bank 0 */
export const ROM_BLOCK = 8;
export const ROM_BLOCKS = 8;

export interface Blocks {
    readonly first: number;
    readonly count: number;
}

/** Blocks 00:8000 to 00:FFFF of the table, when the cartridge's header is at `header`. */
export function romPointers(header: bigint): Uint8Array {
    const bytes = new Uint8Array(ROM_BLOCKS * POINTER_BYTES);
    const v = new DataView(bytes.buffer);
    for (let i = 0; i < ROM_BLOCKS; i++)
        v.setBigUint64(i * POINTER_BYTES, header - BigInt(SNES_HEADER_ADDRESS), true);
    return bytes;
}

/** A piece of the table: whether `count` of its entries from `first` all hold `pointer`. */
export const allHold = (v: DataView, { first, count }: Blocks, pointer: bigint): boolean =>
    Array.from({ length: count }, (_, i) =>
        v.getBigUint64((first + i) * POINTER_BYTES, true),
    ).every(p => p === pointer);

/** `count` entries of the table from block `first`, or null when they can't be read. */
export function entriesAt(
    mem: ProcessMemory,
    table: bigint,
    { first, count }: Blocks,
): DataView | null {
    const bytes = mem.read(table + BigInt(first * POINTER_BYTES), count * POINTER_BYTES);
    return bytes && new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
