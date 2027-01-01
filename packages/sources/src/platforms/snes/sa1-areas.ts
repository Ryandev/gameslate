import { guard } from '@mabelguide/sdk';
import type { ProcessMemory } from '../common/console-memory.js';
import type { SnesRom } from './snes-rom.js';
import { allHold, BANK_BYTES, BLOCKS_PER_BANK, entriesAt } from './snes-table.js';

/*
 * The two areas an SA-1 cartridge has beside the console's work RAM: the chip's own 2 KB, and the
 * cartridge's RAM, which game and save share. Snes9x's table names both, as it does work RAM. But
 * it keeps them in the rooms it asks for anew with each cartridge, so where they are is asked of
 * the table for every read, and never kept.
 */

export const SA1 = 'SA-1';

const CHIP_RAM_ADDRESS = 0x3000n;
const CHIP_RAM_BYTES = 0x800;
/* the block of 00:3000; the console sees it in banks 00 to 3F and 80 to BF, and the first and last
 * must agree: asked before and after every read, so no more of them than that */
const CHIP_RAM_BLOCK = 3;
const CHIP_RAM_BANKS = [0x00, 0xbf];

const CARTRIDGE_RAM_BANK = 0x40;
const CARTRIDGE_RAM_ADDRESS = 0x400000n;
/* Snes9x 1.60 maps 256 KB but has room for 128, and past that is somebody else's memory */
const MOST_CARTRIDGE_RAM_BYTES = 2 * Number(BANK_BYTES);
const KILOBYTE = 1024;

/** A piece of the console's address space that the cartridge adds. */
export interface CartridgeArea {
    /** where the console has it */
    readonly address: bigint;
    readonly bytes: number;
    /** where Snes9x's table says it is now, or null when it names no one place */
    hostIn(mem: ProcessMemory, table: bigint): bigint | null;
}

const chipRam: CartridgeArea = {
    address: CHIP_RAM_ADDRESS,
    bytes: CHIP_RAM_BYTES,
    hostIn(mem, table) {
        const pointers = CHIP_RAM_BANKS.map(bank => {
            const first = bank * BLOCKS_PER_BANK + CHIP_RAM_BLOCK;
            return entriesAt(mem, table, { first, count: 1 })?.getBigUint64(0, true);
        });
        const [pointer] = pointers;
        return pointer && pointers.every(p => p === pointer) ? pointer + CHIP_RAM_ADDRESS : null;
    },
};

const cartridgeRam = (bytes: number): CartridgeArea => ({
    address: CARTRIDGE_RAM_ADDRESS,
    bytes,
    hostIn(mem, table) {
        /* only the banks it fills: past them, one Snes9x repeats it and another goes on */
        const count = Math.ceil(bytes / Number(BANK_BYTES));
        const banks = entriesAt(mem, table, {
            first: CARTRIDGE_RAM_BANK * BLOCKS_PER_BANK,
            count: count * BLOCKS_PER_BANK,
        });
        const pointer = banks?.getBigUint64(0, true);
        if (!banks || !pointer) return null;
        const isWhole = Array.from({ length: count }, (_, bank) =>
            allHold(
                banks,
                { first: bank * BLOCKS_PER_BANK, count: BLOCKS_PER_BANK },
                pointer + BigInt(bank) * BANK_BYTES,
            ),
        ).every(Boolean);
        return isWhole ? pointer : null;
    },
});

/** The areas `rom` adds to work RAM: none but an SA-1 cartridge's are read. */
export function cartridgeAreasOf(rom: SnesRom): CartridgeArea[] {
    if (rom.coprocessor !== SA1) return [];
    const { cartridgeRamBytes: bytes } = rom;
    guard(
        bytes <= MOST_CARTRIDGE_RAM_BYTES,
        () =>
            `the cartridge's header says it has ${bytes / KILOBYTE} KB of RAM, more than is read of an SA-1's`,
    );
    return bytes === 0 ? [chipRam] : [chipRam, cartridgeRam(bytes)];
}
