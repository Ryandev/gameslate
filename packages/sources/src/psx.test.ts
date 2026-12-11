import { describe, expect, it } from 'vitest';
import type { ProcessMemory } from './n64.js';
import {
    bootPathToSerial,
    findPsxRam,
    PSX_RAM_BYTES,
    psxBuildId,
    PsxMemory,
    readPsxDisc,
} from './psx.js';
import { fakePsxEmulator, fakePsxImage, sliceReaderOf } from './testing/psx-fakes.js';

describe('PSX disc headers and RAM search', () => {
    it('reads the same build id and boot anchors from raw Mode 2 .bin and 2048-byte .iso', () => {
        const raw = fakePsxImage({ rawMode2: true });
        const iso = fakePsxImage({ rawMode2: false });
        const dRaw = readPsxDisc(sliceReaderOf(raw.image));
        const dIso = readPsxDisc(sliceReaderOf(iso.image));
        expect(dRaw).not.toBeNull();
        expect(dRaw?.serial).toBe('SLUS-01041');
        expect(dRaw?.volumeId).toBe('PSXFAKE');
        expect(dRaw?.loadAddress).toBe(0x80010000);
        expect(psxBuildId(dRaw!)).toBe(psxBuildId(dIso!));
        expect(bootPathToSerial('BIN\\SCUS_941.63;1')).toBe('SCUS-94163');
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
                    sharedId: '00:42:440932',
                    fileOffset: 0n,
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
