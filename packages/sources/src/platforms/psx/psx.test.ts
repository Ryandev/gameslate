import { describe, expect, it } from 'vitest';
import type { ProcessMemory } from '../common/console-memory.js';
import {
    bootPathToSerial,
    parseSystemCnfBoot,
    PSX_RAM_BYTES,
    psxBuildId,
    readPsxDisc,
} from './psx-disc.js';
import { findPsxRam, psxBootAnchors, PsxMemory } from './psx.js';
import { fakePsxEmulator, fakePsxImage, sliceReaderOf } from './testing/psx-fakes.js';

describe('PSX disc headers and RAM search', () => {
    it('reads the same build id and boot anchors from raw Mode 2 or Mode 1 .bin and 2048-byte .iso', () => {
        const raw = fakePsxImage({ sectors: 'mode2' });
        const mode1 = fakePsxImage({ sectors: 'mode1' });
        const iso = fakePsxImage({ sectors: 'iso' });
        const dRaw = readPsxDisc(sliceReaderOf(raw.image));
        expect(dRaw).not.toBeNull();
        expect(dRaw?.serial).toBe('SLUS-01041');
        expect(dRaw?.volumeId).toBe('PSXFAKE');
        expect(dRaw?.loadAddress).toBe(0x80010000);
        expect(psxBuildId(readPsxDisc(sliceReaderOf(mode1.image))!)).toBe(psxBuildId(dRaw!));
        expect(psxBuildId(readPsxDisc(sliceReaderOf(iso.image))!)).toBe(psxBuildId(dRaw!));
        expect(bootPathToSerial('BIN\\SCUS_941.63;1')).toBe('SCUS-94163');
    });

    it.each([
        ['cdrom:', 'BOOT = cdrom:\\SLUS_010.41;1\r\n', 'SLUS_010.41'],
        ['cdrom0:', 'BOOT=cdrom0:\\SLUS_010.41;1\r\n', 'SLUS_010.41'],
        ['a nested path', 'BOOT = cdrom:\\BIN\\SCUS_941.63;1', 'BIN\\SCUS_941.63'],
        ['no BOOT line', 'TCB = 4\r\n', null],
    ])("reads SYSTEM.CNF's boot path with %s", (_, text, bootPath) => {
        expect(parseSystemCnfBoot(text)).toBe(bootPath);
    });

    it('is not a PSX disc when the boot EXE would load past the 2 MB RAM', () => {
        const { image } = fakePsxImage({ loadAddress: 0x801fffe0 });
        expect(readPsxDisc(sliceReaderOf(image))).toBeNull();
    });

    it.each([
        ['the last 64 bytes of KSEG0 RAM', 0x801fffc0, 0x1fffc0],
        ['a KSEG1 address', 0xa0010000, 0x10000],
    ])("takes a plugin's RAM anchor at %s", (_, ramAddress, ramOffset) => {
        const disc = readPsxDisc(sliceReaderOf(fakePsxImage().image))!;
        const code = Uint8Array.from({ length: 64 }, (_, i) => i);
        const anchors = psxBootAnchors({
            ...disc,
            ramAnchor: { romOffset: 0x900, ramAddress, code },
        });
        expect(anchors.at(-1)).toEqual({ needle: code, ramOffset, romOffset: 0x900 });
    });

    it.each([
        ['running past the end of RAM', 0x801fffc4],
        ['past the 2 MB RAM', 0x80200000],
    ])("refuses a plugin's RAM anchor %s", (_, ramAddress) => {
        const disc = readPsxDisc(sliceReaderOf(fakePsxImage().image))!;
        const code = Uint8Array.from({ length: 64 }, (_, i) => i);
        const ramAnchor = { romOffset: 0x900, ramAddress, code };
        expect(() => psxBootAnchors({ ...disc, ramAnchor })).toThrow(
            `the RAM anchor at 0x${ramAddress.toString(16)} is outside the PlayStation's 2 MB RAM`,
        );
    });

    /* Regression: Vagrant Story's boot EXE is zeros 4 KB in; searching an emulator for them
     * ran the launch wrapper out of heap (2026-12-12). */
    it.each([
        ['zeros', new Uint8Array(64)],
        [
            'one word repeated',
            Uint8Array.from({ length: 64 }, (_, i) => [0x08, 0x00, 0xe0, 0x03][i % 4]!),
        ],
    ])('leaves out disc code that is %s', (_, filler) => {
        const disc = readPsxDisc(sliceReaderOf(fakePsxImage().image))!;
        const anchors = psxBootAnchors({ ...disc, laterCode: filler });
        expect(anchors.map(a => a.romOffset)).toEqual([0x800]);
        expect(psxBootAnchors({ ...disc, bootCode: filler, laterCode: filler })).toEqual([]);
    });

    it("refuses a plugin's RAM anchor that is one word repeated", () => {
        const disc = readPsxDisc(sliceReaderOf(fakePsxImage().image))!;
        const ramAnchor = { romOffset: 0x900, ramAddress: 0x80010100, code: new Uint8Array(64) };
        expect(() => psxBootAnchors({ ...disc, ramAnchor })).toThrow(
            "the RAM anchor at 0x900 in the boot EXE is one word repeated, which can't say where RAM is",
        );
    });

    it('finds 2 MB PSX RAM and reads guest KSEG0/KSEG1 addresses little-endian', () => {
        const { image, exe } = fakePsxImage();
        const disc = readPsxDisc(sliceReaderOf(image))!;
        const emu = fakePsxEmulator(exe, 0x7f0000000000n, 0x100000);
        new DataView(emu.ram.buffer).setUint32(0x100000 + 0x71234, 0xdeadbeef, true);

        const base = findPsxRam(emu, disc);
        expect(base).toBe(0x7f0000000000n + 0x100000n);
        const mem = new PsxMemory(emu, base!, disc, ['retroarch', 'cc.cue']);
        expect(mem.buildId).toBe(psxBuildId(disc));
        expect(mem.read(0x80071234n, 4)?.readUInt32LE(0)).toBe(0xdeadbeef);
        expect(mem.read(0xa0071235n, 2)?.readUInt16LE(0)).toBe(0xadbe);
        expect(mem.read(0xffffffff80071234n, 4)?.readUInt32LE(0)).toBe(0xdeadbeef);
        expect(mem.isValidRange(0x801ffffcn, 4)).toBe(true);
        expect(mem.read(0x801ffffen, 4)).toBeNull();
        expect(mem.read(0n, 4)).toBeNull();
        expect(mem.read(0x80200000n, 4)).toBeNull();
    });

    /* Beetle PSX (`mednafen_psx_hw`) and PCSX-ReARMed map the console's four 2 MB RAM mirrors
     * (`0x10000000..0x10800000`) `rw-s` from one shared `lightrec_memfd` at file offset 0. */
    it('collapses shared memfd hardware mirrors into one RAM base while rejecting two distinct copies', () => {
        const { image, exe } = fakePsxImage();
        const disc = readPsxDisc(sliceReaderOf(image))!;
        const backing = fakePsxEmulator(exe, 0x10000000n, 0);
        const mirrored: ProcessMemory = {
            regions: () =>
                [0n, 0x200000n, 0x400000n, 0x600000n].map(off => ({
                    start: 0x10000000n + off,
                    end: 0x10200000n + off,
                    shared: { id: '00:42:440932', fileOffset: 0n },
                })),
            read: (address, length) => {
                const mirrorOffset = (address - 0x10000000n) % BigInt(PSX_RAM_BYTES);
                return backing.read(0x10000000n + mirrorOffset, length);
            },
        };
        expect(findPsxRam(mirrored, disc)).toBe(0x10000000n);

        const copyB = fakePsxEmulator(exe, 0x30000000n, 0);
        const twoPrivate: ProcessMemory = {
            regions: () => [...backing.regions(), ...copyB.regions()],
            read: (a, n) => backing.read(a, n) ?? copyB.read(a, n),
        };
        expect(() => findPsxRam(twoPrivate, disc)).toThrow(/in 2 places/);
    });

    it('ignores cached copies of the PS-X EXE file and falls back to 4 KB later code or ramAnchor', () => {
        const { image, exe } = fakePsxImage();
        const disc = readPsxDisc(sliceReaderOf(image))!;
        const live = fakePsxEmulator(exe, 0x20000000n, 0);
        live.ram.fill(0, 0x10000, 0x10100);
        const cacheRegion = new Uint8Array(PSX_RAM_BYTES * 2);
        cacheRegion.set(exe, 0x40000);
        const both: ProcessMemory = {
            regions: () => [
                { start: 0x10000000n, end: 0x10000000n + BigInt(cacheRegion.length) },
                ...live.regions(),
            ],
            read: (address, length) => {
                const at = Number(address - 0x10000000n);
                return at >= 0 && at + length <= cacheRegion.length
                    ? cacheRegion.subarray(at, at + length)
                    : live.read(address, length);
            },
        };
        expect(findPsxRam(both, disc)).toBe(0x20000000n);

        live.ram.fill(0, 0x11000, 0x11100);
        expect(findPsxRam(live, disc)).toBeNull();
        const anchored = {
            ...disc,
            ramAnchor: {
                code: exe.slice(0x1c00, 0x1c40),
                romOffset: 0x1c00,
                ramAddress: 0x80011400,
            },
        };
        expect(findPsxRam(live, anchored)).toBe(0x20000000n);
    });
});
