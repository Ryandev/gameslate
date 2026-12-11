import { describe, expect, it } from 'vitest';
import {
    findRdram,
    ipl3LoadOffset,
    N64Memory,
    RDRAM_BYTES,
    readN64Rom,
    swapWords,
    toBigEndianRom,
} from './n64.js';
import type { ProcessMemory } from '../common/console-memory.js';
import { crc32 } from '../common/crc32.js';
import { fakeEmulator, fakeRom, reorder } from './testing/n64-fakes.js';

describe('N64 ROM headers', () => {
    it('reads the same facts from .z64, .v64 and .n64 dumps', () => {
        const z64 = fakeRom();
        for (const image of [z64, reorder(z64, [1, 0, 3, 2]), reorder(z64, [3, 2, 1, 0])]) {
            const rom = readN64Rom(image);
            expect(rom).toMatchObject({
                gameCode: 'NTST',
                version: 2,
                entryPoint: 0x80000400,
                loadAddress: 0x80000400,
            });
            expect(rom?.bootCode).toEqual(z64.subarray(0x1000, 0x1040));
        }
        expect(toBigEndianRom(new Uint8Array(16))).toBeNull();
    });
});

describe('finding RDRAM in an emulator', () => {
    const rom = readN64Rom(fakeRom())!;

    it("finds it by the game's own code, and reads guest addresses big-endian", () => {
        const emu = fakeEmulator(fakeRom(), 0x7f0000000000n, 0xb00000);
        const base = findRdram(emu, rom);
        expect(base).toBe(0x7f0000000000n + 0xb00000n);
        const mem = new N64Memory(emu, base!, rom, ['gopher64', 'game.z64']);
        expect(mem.buildId).toBe('NTST.2');
        expect(mem.read(0x80000318n, 4)?.readUInt32BE(0)).toBe(0x00800000);
        /* unaligned, and through the uncached KSEG1 mirror */
        expect(mem.read(0xa0000319n, 2)?.readUInt16BE(0)).toBe(0x8000);
        expect(mem.read(0x80000400n, 3)?.data).toEqual(fakeRom().subarray(0x1000, 0x1003));
    });

    it('refuses addresses past RDRAM, and finds nothing before the game has booted', () => {
        const emu = fakeEmulator(fakeRom(), 0x1000n, 0);
        const mem = new N64Memory(emu, findRdram(emu, rom)!, rom, []);
        expect(mem.read(0x807ffffen, 4)).toBeNull();
        expect(mem.isValidRange(0x807ffffcn, 4)).toBe(true);
        const blank: ProcessMemory = {
            regions: () => [{ start: 0n, end: BigInt(RDRAM_BYTES) }],
            read: (_a, l) => new Uint8Array(l),
        };
        expect(findRdram(blank, rom)).toBeNull();
    });

    /* Regression: Majora's Mask draws its low framebuffer over its entry code once running,
     * so the first anchor is gone; the code 4 KB in is still there. */
    it('finds a game that drew over its entry code by the code 4 KB in', () => {
        const image = new Uint8Array(0x2100);
        image.set(fakeRom());
        for (let i = 0x2000; i < 0x2100; i++) image[i] = (i * 53 + 7) & 0xff;
        const later = readN64Rom(image)!;
        const emu = fakeEmulator(image, 0x7f0000000000n, 0x100000);
        /* the entry code at 0x80000400 overwritten; the later code at 0x80001400 */
        const guest = new Uint8Array(0x100);
        guest.set(image.subarray(0x2000, 0x2100));
        emu.ram.set(swapWords(new Uint8Array(0x100)), 0x100000 + 0x400);
        emu.ram.set(swapWords(guest), 0x100000 + 0x1400);
        expect(findRdram(emu, later)).toBe(0x7f0000000000n + 0x100000n);
    });

    /* Regression: Mario Tennis boots a decompressor at 0x80300000 and draws over it, and its later
     * code too, so it was never found; its plugin names code that stays put (ROM 0x1300 sits at
     * 0x80042F50 in every snapshot of three replays). */
    it('finds a game that drew over both by the code its plugin names, and not without it', () => {
        const image = new Uint8Array(0x2100);
        image.set(fakeRom());
        /* not periodic: the later code must differ from the named bytes */
        for (let i = 0x1100; i < 0x2100; i++) image[i] = (Math.imul(i, 0x9e3779b1) >>> 19) & 0xff;
        const named = image.subarray(0x1300, 0x1340);
        const emu = fakeEmulator(image, 0x7f0000000000n, 0x100000);
        emu.ram.set(swapWords(new Uint8Array(0x100)), 0x100000 + 0x400);
        const guest = new Uint8Array(0x40);
        guest.set(named);
        emu.ram.set(swapWords(guest), 0x100000 + 0x42f50);
        const plain = readN64Rom(image)!;
        expect(findRdram(emu, plain)).toBeNull();
        const anchored = {
            ...plain,
            ramAnchor: { code: named.slice(), romOffset: 0x1300, ramAddress: 0x80042f50 },
        };
        expect(findRdram(emu, anchored)).toBe(0x7f0000000000n + 0x100000n);
        /* the emulator's copy of the cartridge holds the bytes too, with the header 0x1300 before
         * them: that one isn't RAM */
        emu.ram.set(swapWords(image), 0x50000);
        expect(findRdram(emu, anchored)).toBe(0x7f0000000000n + 0x100000n);
    });

    /* Two copies would mean guessing which is live. */
    it('refuses to choose between two copies of the game code', () => {
        const a = fakeEmulator(fakeRom(), 0x10000000n, 0);
        const b = fakeEmulator(fakeRom(), 0x20000000n, 0);
        const both: ProcessMemory = {
            regions: () => [...a.regions(), ...b.regions()],
            read: (address, length) => a.read(address, length) ?? b.read(address, length),
        };
        expect(() => findRdram(both, rom)).toThrow(/in 2 places/);
    });

    /* The N64's search keeps every mapping its own: two copies mapped `rw-s` from one file at
     * one offset still count as two (only the PlayStation's mirrors collapse; docs/platforms.md). */
    it('counts rw-s aliases of one backing as two copies, as it always has', () => {
        const a = fakeEmulator(fakeRom(), 0x10000000n, 0);
        const b = fakeEmulator(fakeRom(), 0x20000000n, 0);
        const shared = { id: '00:05:9', fileOffset: 0n };
        const aliases: ProcessMemory = {
            regions: () => [...a.regions(), ...b.regions()].map(r => ({ ...r, shared })),
            read: (address, length) => a.read(address, length) ?? b.read(address, length),
        };
        expect(() => findRdram(aliases, rom)).toThrow(/in 2 places/);
    });

    /* Review fixes: a null or wild pointer is not RAM byte 0; 64-bit code sign-extends. */
    it('refuses addresses outside KSEG0/KSEG1, and accepts their sign-extended forms', () => {
        const emu = fakeEmulator(fakeRom(), 0x1000n, 0);
        const mem = new N64Memory(emu, findRdram(emu, rom)!, rom, []);
        for (const bad of [0n, 0x1000n, 0x7fff0318n, 0xc0000318n]) {
            expect(mem.read(bad, 4)).toBeNull();
            expect(mem.isValidRange(bad, 4)).toBe(false);
        }
        expect(mem.read(0xffffffff80000318n, 4)?.readUInt32BE(0)).toBe(0x00800000);
    });

    it("ignores the emulator's own copy of the ROM (no live osMemSize there)", () => {
        const live = fakeEmulator(fakeRom(), 0x20000000n, 0);
        const romCopy = new Uint8Array(RDRAM_BYTES);
        romCopy.set(swapWords(fakeRom()), 0); // boot code at 0x1000, 0x318 holds ROM header bytes
        const both: ProcessMemory = {
            regions: () => [
                { start: 0x10000000n, end: 0x10000000n + BigInt(RDRAM_BYTES) },
                ...live.regions(),
            ],
            read: (address, length) => {
                const at = Number(address - 0x10000000n);
                return at >= 0 && at + length <= romCopy.length
                    ? romCopy.subarray(at, at + length)
                    : live.read(address, length);
            },
        };
        expect(findRdram(both, rom)).toBe(0x20000000n);
    });

    /* Yoshi's Story under RetroArch (2026-12-01): in the cartridge image, the word where a live
     * console keeps osMemSize happens to read as a RAM size, so the copy passed as live RAM and the
     * game "was in 2 places". The ROM header in front of the code gives the copy away first. */
    it('ignores a ROM copy even when its osMemSize spot reads as a RAM size', () => {
        const live = fakeEmulator(fakeRom(), 0x20000000n, 0);
        /* the cartridge sits inside a mapping bigger than RAM (RetroArch's: RDRAM + 0x10000c00) */
        const romCopy = new Uint8Array(RDRAM_BYTES * 2);
        romCopy.set(swapWords(fakeRom()), 0);
        /* the copy's base is 0xC00 in (code at ROM 0x1000 lands 0x400 into RAM): its "osMemSize" */
        const size = new Uint8Array(4);
        new DataView(size.buffer).setUint32(0, RDRAM_BYTES);
        romCopy.set(swapWords(size), 0xc00 + 0x318);
        const both: ProcessMemory = {
            regions: () => [
                { start: 0x10000000n, end: 0x10000000n + BigInt(RDRAM_BYTES * 2) },
                ...live.regions(),
            ],
            read: (address, length) => {
                const at = Number(address - 0x10000000n);
                return at >= 0 && at + length <= romCopy.length
                    ? romCopy.subarray(at, at + length)
                    : live.read(address, length);
            },
        };
        expect(findRdram(both, rom)).toBe(0x20000000n);
    });

    /* Paper Mario: the low-memory boot values read zero in Gopher64 (2026-11-30) */
    it('finds a game whose osMemSize reads zero, and still not the ROM copy', () => {
        const live = fakeEmulator(fakeRom(), 0x20000000n, 0);
        live.ram.fill(0, 0x318, 0x31c);
        expect(findRdram(live, rom)).toBe(0x20000000n);
        const romCopy = new Uint8Array(RDRAM_BYTES);
        romCopy.set(swapWords(fakeRom()), 0); // header at 0, boot code at 0x1000
        const copyOnly: ProcessMemory = {
            regions: () => [{ start: 0x10000000n, end: 0x10000000n + BigInt(RDRAM_BYTES) }],
            read: (address, length) => {
                const at = Number(address - 0x10000000n);
                return at >= 0 && at + length <= romCopy.length
                    ? romCopy.subarray(at, at + length)
                    : null;
            },
        };
        expect(findRdram(copyOnly, rom)).toBeNull();
    });

    it.each([
        ['CIC-6102 (Mario Kart 64)', 0x90bb6cb5, 0],
        ['CIC-6103 (Paper Mario, Banjo-Kazooie)', 0x0b050ee0, 0x100000],
        ['CIC-6106', 0xacc8580a, 0x200000],
    ])("knows %s's boot code moves the game by its offset", (_, crc, offset) => {
        expect(ipl3LoadOffset(crc)).toBe(offset);
    });

    it('checks boot code with the standard CRC-32', () => {
        expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    });

    /* Paper Mario's header says 0x80125C00; its 6103 boot chip loads the code 1 MB lower */
    it("finds a 6103 game by where its code really lands, not the header's entry point", () => {
        const emu = fakeEmulator(fakeRom(), 0x20000000n, 0);
        const moved = { ...rom, entryPoint: 0x80100400, loadAddress: 0x80000400 };
        expect(findRdram(emu, moved)).toBe(0x20000000n);
        expect(findRdram(emu, { ...moved, loadAddress: moved.entryPoint })).toBeNull();
    });

    it('throws rather than skip memory it could not read', () => {
        const emu = fakeEmulator(fakeRom(), 0x1000n, 0);
        const flaky: ProcessMemory = { regions: () => emu.regions(), read: () => null };
        expect(() => findRdram(flaky, rom)).toThrow(/could not read/);
    });
});
