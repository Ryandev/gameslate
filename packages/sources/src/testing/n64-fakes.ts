import { RDRAM_BYTES, swapWords } from '../n64.js';
import type { ProcessMemory } from '../platforms/common/console-memory.js';

/* Synthetic N64 ROMs and emulator processes for tests (no game data). */

/* A synthetic ROM (no game data): header magic, entry point, game code, then code bytes. */
export function fakeRom(): Uint8Array {
    const rom = new Uint8Array(0x1100);
    const v = new DataView(rom.buffer);
    v.setUint32(0, 0x80371240);
    v.setUint32(0x08, 0x80000400);
    rom.set([0x4e, 0x54, 0x53, 0x54], 0x3b); // "NTST"
    rom[0x3f] = 2;
    for (let i = 0x1000; i < 0x1100; i++) rom[i] = (i * 37 + 11) & 0xff;
    return rom;
}

/* 16-bit swapped (.v64) and 32-bit little-endian (.n64) dumps of the same ROM */
export const reorder = (rom: Uint8Array, order: number[]) =>
    rom.map((_, i) => rom[(i & ~3) + (order[i & 3] ?? 0)] ?? 0);

/* An emulator process: one region holding RDRAM (as little-endian words) at `base`. */
export function fakeEmulator(
    rom: Uint8Array,
    regionStart: bigint,
    rdramOffset: number,
): ProcessMemory & { ram: Uint8Array } {
    const region = new Uint8Array(rdramOffset + RDRAM_BYTES);
    const guest = new Uint8Array(RDRAM_BYTES);
    guest.set(rom.subarray(0x1000, 0x1100), 0x400); // what the boot code copies
    new DataView(guest.buffer).setUint32(0x318, 0x00800000); // osMemSize
    region.set(swapWords(guest), rdramOffset);
    return {
        ram: region,
        regions: () => [{ start: regionStart, end: regionStart + BigInt(region.length) }],
        read: (address, length) => {
            const at = Number(address - regionStart);
            return at >= 0 && at + length <= region.length
                ? region.subarray(at, at + length)
                : null;
        },
    };
}
