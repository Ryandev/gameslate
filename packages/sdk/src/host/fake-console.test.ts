import { describe, expect, it } from 'vitest';
import { fakeConsoleMemory, fakeN64Memory, fakePsxMemory } from './fake-console.js';

const MB = 1024 * 1024;

describe('fake console memory', () => {
    it('writes and reads an N64 value big-endian, in KSEG0 and KSEG1 alike', () => {
        const n64 = fakeN64Memory({ buildId: 'NTST.0' });
        n64.write(0x80001000, 4, 0x12345678);
        expect([...(n64.memory.read(0x80001000n, 4)?.data ?? [])]).toEqual([
            0x12, 0x34, 0x56, 0x78,
        ]);
        expect(n64.memory.read(0xa0001000n, 4)?.readUInt32BE(0)).toBe(0x12345678);
        expect(n64.memory.read(0xffffffff80001000n, 2)?.readUInt16BE(0)).toBe(0x1234);
        expect(n64.memory.buildId).toBe('NTST.0');
    });

    it('writes and reads a PlayStation value little-endian', () => {
        const psx = fakePsxMemory({ buildId: 'SLUS-00000.0' });
        psx.write(0x80010000, 2, 0xbeef);
        psx.writeFloat(0x80010004, 1.5);
        expect([...(psx.memory.read(0x80010000n, 2)?.data ?? [])]).toEqual([0xef, 0xbe]);
        expect(psx.memory.read(0x80010004n, 4)?.readFloatLE(0)).toBe(1.5);
    });

    /* a null or wild pointer must not read RAM byte 0, as in the core's readers */
    it.each([
        ['n64', '0x0', 4, false],
        ['n64', '0x00001000', 4, false],
        ['n64', '0x80000000', 4, true],
        ['n64', '0x807ffffc', 4, true],
        ['n64', '0x807ffffd', 4, false],
        ['n64', '0x80800000', 1, false],
        ['n64', '0xc0000000', 4, false],
        ['psx', '0x801ffffc', 4, true],
        ['psx', '0x80200000', 1, false],
        ['psx', '0xa01ffffc', 4, true],
        ['psx', '0x00010000', 4, false],
    ] as const)('%s reads %s (%i bytes): %s', (console, hex, n, valid) => {
        const address = BigInt(hex);
        const { memory } = fakeConsoleMemory(console, { buildId: 'x' });
        expect(memory.isValidRange(address, n)).toBe(valid);
        expect(memory.read(address, n) !== null).toBe(valid);
    });

    /* the emulator holds 8 MB without the Expansion Pak too, and the core reads all of it */
    it('takes an N64 snapshot of 4 or 8 MB, a 4 MB one read as 8 MB with zeros above it', () => {
        const snapshot = new Uint8Array(4 * MB);
        snapshot[0x3ffffc] = 9;
        const small = fakeN64Memory({ buildId: 'x', ram: snapshot });
        expect(small.ram).toHaveLength(8 * MB);
        expect(small.memory.read(0x803ffffcn, 1)?.data[0]).toBe(9);
        expect(small.memory.read(0x80400000n, 4)?.data).toEqual(new Uint8Array(4));
        expect(small.memory.isValidRange(0x807ffffcn, 4)).toBe(true);
        expect(() => fakeN64Memory({ buildId: 'x', ram: new Uint8Array(MB) })).toThrow(
            /4 MB or 8 MB, not 1048576 bytes/,
        );
        expect(() => fakePsxMemory({ buildId: 'x', ram: new Uint8Array(4 * MB) })).toThrow(/2 MB/);
    });

    it('reads a snapshot as given', () => {
        const ram = new Uint8Array(2 * MB);
        ram[0x10] = 7;
        expect(fakePsxMemory({ buildId: 'x', ram }).memory.read(0x80000010n, 1)?.data[0]).toBe(7);
    });

    it('refuses a write outside RAM', () => {
        expect(() => fakeN64Memory({ buildId: 'x' }).write(0, 4, 1)).toThrow(
            /0x0 isn't in the n64's RAM/,
        );
        expect(() => fakePsxMemory({ buildId: 'x' }).write(0x80200000, 1, 1)).toThrow(/RAM/);
    });
});
