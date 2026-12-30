import { CONSOLE_RAM, fakeConsoleMemory, type FakeConsoleId } from '@mabelguide/sdk/host';
import { describe, expect, it } from 'vitest';
import type { ConsoleMemory, ProcessMemory } from './common/console-memory.js';
import { N64Memory, RDRAM_BYTES } from './n64/n64.js';
import { PSX_RAM_BYTES } from './psx/psx-disc.js';
import { PsxMemory } from './psx/psx.js';

/*
 * The sdk's fake console memory (what plugin tests read) answers every address as the core's
 * readers do, so a pointer the core reads null reads null in a plugin's test too.
 */

const RAM_BASE = 0x10000000n;

/* an emulator process holding a whole console RAM of zeros at RAM_BASE */
function zeroProcess(bytes: number): ProcessMemory {
    return {
        regions: () => [{ start: RAM_BASE, end: RAM_BASE + BigInt(bytes) }],
        read: (address, length) => {
            const at = Number(address - RAM_BASE);
            return at >= 0 && at + length <= bytes ? new Uint8Array(length) : null;
        },
    };
}

const core: Record<FakeConsoleId, () => ConsoleMemory> = {
    n64: () =>
        new N64Memory(
            zeroProcess(RDRAM_BYTES),
            RAM_BASE,
            {
                gameCode: 'NTST',
                version: 0,
                entryPoint: 0x80000400,
                loadAddress: 0x80000400,
                bootCode: new Uint8Array(64),
            },
            [],
        ),
    psx: () =>
        new PsxMemory(
            zeroProcess(PSX_RAM_BYTES),
            RAM_BASE,
            {
                serial: 'SLUS-00000',
                exeCrc32: 0,
                volumeId: 'TEST',
                bootPath: 'SLUS_000.00',
                loadAddress: 0x80010000,
                bootCode: new Uint8Array(64),
            },
            [],
        ),
};

const ADDRESSES = [
    0n,
    4n,
    0x00100000n,
    0x1fc00000n,
    0x7ffffffcn,
    0x80000000n,
    0x801ffffcn,
    0x801ffffdn,
    0x80200000n,
    0x803ffffcn,
    0x807ffffcn,
    0x807ffffdn,
    0x80800000n,
    0x9ffffffcn,
    0xa0000000n,
    0xa01ffffcn,
    0xa07ffffcn,
    0xa0800000n,
    0xc0000000n,
    0xffffffff80000000n,
    0xffffffff807ffffcn,
    0xffffffffa0000000n,
];

describe("the sdk's fake console memory", () => {
    it.each<[string, FakeConsoleId, number | undefined]>([
        ['n64', 'n64', undefined],
        ['n64 from a 4 MB snapshot', 'n64', 4 * 1024 * 1024],
        ['psx', 'psx', undefined],
    ])("%s: bounds and byte order are the core reader's", (_, console, snapshotBytes) => {
        const real = core[console]();
        const fake = fakeConsoleMemory(console, {
            buildId: 'x',
            ...(snapshotBytes === undefined ? {} : { ram: new Uint8Array(snapshotBytes) }),
        }).memory;
        const differ = ADDRESSES.flatMap(address =>
            [1, 4].flatMap(n =>
                fake.isValidRange(address, n) === real.isValidRange(address, n) &&
                (fake.read(address, n) === null) === (real.read(address, n) === null)
                    ? []
                    : [`0x${address.toString(16)} (${n})`],
            ),
        );
        expect(differ).toEqual([]);
        expect(CONSOLE_RAM[console].byteOrder).toBe(real.byteOrder);
    });

    it('takes the RAM sizes the core reads', () => {
        expect(Math.max(...CONSOLE_RAM.n64.sizes)).toBe(RDRAM_BYTES);
        expect(CONSOLE_RAM.psx.sizes).toEqual([PSX_RAM_BYTES]);
    });
});
