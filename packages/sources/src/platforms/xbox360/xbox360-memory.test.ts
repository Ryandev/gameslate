import { describe, expect, it } from 'vitest';
import type { ProcessMemory } from '../common/console-memory.js';
import { parseProcMaps, sharedReadableRegionsOf } from '../../os/linux/proc-memory.js';
import { RAM_NOT_FOUND_MS } from '../common/ram-locator.js';
import { MemorySearches } from '../common/ram-search.js';
import { readXex } from './xex.js';
import { xbox360MemoryOf, Xbox360Memory, xeniaGuestBases } from './xbox360-memory.js';
import { FAKE_BUILD_ID, fakePeHead, FakeXenia, fakeXexHeader } from './testing/xbox360-fakes.js';

const MEM_PATH = '/proc/4242/mem';
const xex = readXex(fakeXexHeader())!;

function attach(fake: ProcessMemory, searches = new MemorySearches()) {
    return xbox360MemoryOf(fake, xex, ['xenia_canary.exe', 'game.iso'], {
        memPath: MEM_PATH,
        searches,
    });
}

describe('xeniaGuestBases', () => {
    it("SETTINGS-62: finds Xenia's guest at the power of two its views start at, and nowhere else", () => {
        expect(xeniaGuestBases(new FakeXenia())).toEqual([0x2_0000_0000n]);
        expect(xeniaGuestBases(new FakeXenia({ bases: [0x4_0000_0000n] }))).toEqual([
            0x4_0000_0000n,
        ]);
    });

    it("finds the guest in a process's maps shaped as Wine's on the PC run, and only there", () => {
        /* the shapes of the 2026-12-14 run's /proc/<pid>/maps: views split by protection, each
         * piece with its own file offset; the 0x9 heap and the physical views mapping other
         * offsets; Wine's own small memfds at low addresses */
        const MEMFD = '00:01 9725 /memfd:wine-mapping (deleted)';
        const maps = [
            `7ffe0000-7fff0000 rw-s 00000000 00:01 9724 /memfd:wine-mapping (deleted)`,
            `100000000-100010000 rw-s 00010000 00:01 9800 /memfd:wine-mapping (deleted)`,
            `200000000-200010000 ---s 00000000 ${MEMFD}`,
            `200010000-200030000 rw-s 00010000 ${MEMFD}`,
            `240000000-240100000 rw-s 40000000 ${MEMFD}`,
            `27f000000-27f100000 rw-s 100000000 ${MEMFD}`,
            `280000000-282000000 ---s 80000000 ${MEMFD}`,
            `282000000-282400000 rw-s 82000000 ${MEMFD}`,
            `290000000-290100000 rw-s 80000000 ${MEMFD}`,
            `2a0000000-2a0100000 rw-s 100000000 ${MEMFD}`,
            `2c0000000-2c0100000 rw-s 100000000 ${MEMFD}`,
            `2e0001000-2e0101000 rw-s 100000000 ${MEMFD}`,
            `7f0000000000-7f0000021000 rw-p 00000000 00:00 0`,
        ].join('\n');
        const regions = sharedReadableRegionsOf(parseProcMaps(maps));
        expect(xeniaGuestBases({ regions: () => regions, read: () => null })).toEqual([
            0x2_0000_0000n,
        ]);
    });

    it("doesn't take a physical view for the guest, wherever its offset would put guest 0", () => {
        /* physical memory sits at file offset 0x1_0000_0000: a view of it at 0x2_0000_0000 would
         * put "guest 0" at 0x1_0000_0000, a power of two from 4 GiB */
        const regions = sharedReadableRegionsOf(
            parseProcMaps('200000000-200100000 rw-s 100000000 00:01 9725 /memfd:wine-mapping'),
        );
        expect(xeniaGuestBases({ regions: () => regions, read: () => null })).toEqual([]);
    });

    it("doesn't take a shared mapping at a base Xenia can't choose (below 4 GiB, not a power of two)", () => {
        expect(xeniaGuestBases(new FakeXenia({ bases: [0x8000_0000n] }))).toEqual([]);
        expect(xeniaGuestBases(new FakeXenia({ bases: [0x3_0000_0000n] }))).toEqual([]);
    });
});

describe('xbox360MemoryOf', () => {
    it('SETTINGS-62: reads the guest by 32-bit address, big-endian, once the executable at its load address is the disc’s', () => {
        const fake = new FakeXenia();
        fake.pokeFile(fake.firstId, 0x4000_1000n, Uint8Array.of(0x12, 0x34, 0x56, 0x78));
        const memory = attach(fake);
        expect(memory?.byteOrder).toBe('big');
        expect(memory?.buildId).toBe(FAKE_BUILD_ID);
        expect(memory?.guestBase).toBe(0x2_0000_0000n);
        expect(memory?.read(0x4000_1000n, 4)?.readUInt32BE(0)).toBe(0x12345678);
        expect(memory?.read(0x8200_0000n, 2)?.data).toEqual(Uint8Array.of(0x4d, 0x5a));
    });

    it('SETTINGS-62: reads 0xE0000000 up 0x1000 further on, as Xenia keeps it on Windows', () => {
        const fake = new FakeXenia();
        /* physical 0x2000: guest 0xA0002000, and guest 0xE0001000 */
        fake.pokeFile(fake.firstId, 0x1_0000_2000n, Uint8Array.of(0xab, 0xcd));
        const memory = attach(fake);
        expect(memory?.read(0xa000_2000n, 2)?.data).toEqual(Uint8Array.of(0xab, 0xcd));
        expect(memory?.read(0xe000_1000n, 2)?.data).toEqual(Uint8Array.of(0xab, 0xcd));
    });

    it('reads nothing outside the guest, or across 0xE0000000', () => {
        const memory = new Xbox360Memory(new FakeXenia(), 0x2_0000_0000n, FAKE_BUILD_ID, []);
        expect(memory.read(0xffff_fffen, 4)).toBeNull();
        expect(memory.read(0xdfff_fffen, 4)).toBeNull();
        expect(memory.read(-1n, 4)).toBeNull();
        expect(memory.read(0x4000_0000n, 0)).toBeNull();
        expect(memory.isValidRange(0xffff_effcn, 4)).toBe(true);
        /* shifted 0x1000, the guest's last page would be Xenia's physical memory */
        expect(memory.isValidRange(0xffff_f000n, 4)).toBe(false);
        expect(memory.read(0xffff_fffcn, 4)).toBeNull();
    });

    it('waits (null) while Xenia has no executable at the load address', () => {
        expect(attach(new FakeXenia({ peHead: null }))).toBeNull();
        /* a DOS header whose PE header is out of reach, or not there */
        expect(
            attach(new FakeXenia({ peHead: fakePeHead(undefined, undefined, { lfanew: 0x2000 }) })),
        ).toBeNull();
        const noSignature = fakePeHead();
        noSignature[0x120] = 0;
        expect(attach(new FakeXenia({ peHead: noSignature }))).toBeNull();
    });

    it('SETTINGS-62: refuses another executable at the load address (a title update), naming both', () => {
        const fake = new FakeXenia({ peHead: fakePeHead(0x1111, 0x2222) });
        expect(() => attach(fake)).toThrow(
            /isn't its disc's executable \(checksum 0x1111, timestamp 0x2222; the disc's is checksum 0x12abcd, timestamp 0x4909cb82\): a title update/,
        );
    });

    it("takes the guest that holds the disc's executable over another place with an executable", () => {
        const fake = new FakeXenia({ bases: [0x2_0000_0000n, 0x4_0000_0000n] });
        fake.pokeFile('00:01:9725', 0x8200_0000n, fakePeHead(0x1111, 0x2222));
        expect(attach(fake)?.guestBase).toBe(0x4_0000_0000n);
    });

    it('does not take the copy of the PE header in a private heap for the guest', () => {
        /* the fake's heap holds the header; with no Xenia views, nothing is found */
        const fake = new FakeXenia();
        const heapOnly: ProcessMemory = {
            regions: () => fake.regions().filter(r => !r.shared),
            read: (a, n) => fake.read(a, n),
        };
        expect(attach(heapOnly)).toBeNull();
    });

    it('SETTINGS-62: refuses two Xenia guests that both run the game', () => {
        const fake = new FakeXenia({ bases: [0x2_0000_0000n, 0x4_0000_0000n] });
        expect(() => attach(fake)).toThrow(
            /the game's RAM is in 2 places \(Xenia guests at 0x200000000, 0x400000000\)/,
        );
    });

    it('says it was not found after RAM_NOT_FOUND_MS, and not before', () => {
        let now = 0;
        const searches = new MemorySearches(() => now);
        const fake = new FakeXenia({ peHead: null });
        expect(attach(fake, searches)).toBeNull();
        now = RAM_NOT_FOUND_MS - 1;
        expect(attach(fake, searches)).toBeNull();
        now = RAM_NOT_FOUND_MS;
        expect(() => attach(fake, searches)).toThrow(
            /wasn't found in the emulator's memory after 60 s/,
        );
    });

    it('starts the clock again once it has found the game (Xenia restarted)', () => {
        let now = 0;
        const searches = new MemorySearches(() => now);
        expect(attach(new FakeXenia({ peHead: null }), searches)).toBeNull();
        now = RAM_NOT_FOUND_MS - 1;
        expect(attach(new FakeXenia(), searches)).not.toBeNull();
        now = RAM_NOT_FOUND_MS + 1;
        expect(attach(new FakeXenia({ peHead: null }), searches)).toBeNull();
    });
});
