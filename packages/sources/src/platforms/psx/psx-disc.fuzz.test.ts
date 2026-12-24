import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fuzzParameters } from '../../testing/fuzz-settings.js';
import {
    bootPathToSerial,
    parseSystemCnfBoot,
    psxBuildId,
    readPsxDisc,
    type PsxDisc,
    type ReadDiscSlice,
} from './psx-disc.js';

/*
 * Property tests of the PlayStation disc reader. A disc image is a file the player picked, so
 * every field it holds (the root folder's place and size, an entry's size, SYSTEM.CNF's text) is
 * untrusted: for any image `readPsxDisc` returns null or a disc whose build id has the shape a
 * pack pins, or throws an Error, and no single read it asks for is larger than a PS-X EXE
 * (4 MiB, in raw sectors) plus a folder. The image is built here from made-up bytes, never from a
 * game. Run counts and the seed come from the environment (`testing/fuzz-settings.ts`).
 */
const PARAMS = fuzzParameters();
const TIMEOUT_MS = 60_000;

/* the shape psx-platform.ts pins a build by (a copy: that constant is private to it) */
const PSX_BUILD_ID = /^[A-Za-z0-9._-]+\.[0-9a-f]{8}$/;

const SECTOR = 2048;
/* the biggest legitimate read: a 4 MiB boot EXE in 2352-byte raw sectors is under 5 MB */
const MAX_READ_BYTES = 8 * 1024 * 1024;

/** An image of sparse regions; `asked` records the biggest read, and one past the bound is
 * refused without allocating it. */
function imageOf(regions: readonly { at: number; bytes: Uint8Array }[], length: number) {
    const state = { biggestRead: 0 };
    const read: ReadDiscSlice = (offset, size) => {
        state.biggestRead = Math.max(state.biggestRead, size);
        if (size > MAX_READ_BYTES || offset < 0 || offset + size > length) return null;
        const out = new Uint8Array(size);
        for (const r of regions) {
            const from = Math.max(offset, r.at);
            const to = Math.min(offset + size, r.at + r.bytes.length);
            if (from < to) out.set(r.bytes.subarray(from - r.at, to - r.at), from - offset);
        }
        return out;
    };
    return { read, state };
}

const text = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0) & 0xff);

function directoryEntry(e: { name: string; lba: number; size: number; dir: boolean }) {
    const name = text(e.name);
    const len = 33 + name.length + (name.length % 2 === 0 ? 1 : 0);
    const out = new Uint8Array(len);
    const view = new DataView(out.buffer);
    out[0] = len;
    view.setUint32(2, e.lba, true);
    view.setUint32(10, e.size, true);
    out[25] = e.dir ? 2 : 0;
    out[32] = name.length;
    out.set(name, 33);
    return out;
}

const uint32 = fc.oneof(
    fc.nat({ max: 40 }),
    fc.constantFrom(0, 0x7fffffff, 0x80000000, 0xffffffff),
    fc.integer({ min: 0, max: 0xffffffff }),
);
const entryName = fc.oneof(
    fc.constantFrom('SYSTEM.CNF;1', 'SYSTEM.CNF', 'SLUS_010.41;1', 'SUB', 'GAME.EXE;1'),
    fc.string({ maxLength: 12 }),
);
const entry = fc.record({
    name: entryName,
    lba: uint32,
    size: uint32,
    dir: fc.boolean(),
});
const cnfText = fc.oneof(
    fc.constantFrom(
        'BOOT = cdrom:\\SLUS_010.41;1\r\nTCB = 4\r\n',
        'BOOT=cdrom:SUB\\SLUS_010.41;1',
        'BOOT = cdrom:\\',
        'BOOT = cdrom:  \r\n',
    ),
    fc.string({ maxLength: 80 }),
);
const randomSector = fc.uint8Array({ minLength: 8, maxLength: 64 });

const discImage = fc
    .record({
        volumeId: fc.string({ maxLength: 32 }),
        rootLba: fc.oneof(fc.constant(17), uint32),
        rootSize: fc.oneof(fc.constant(SECTOR), uint32),
        root: fc.array(entry, { maxLength: 6 }),
        sub: fc.array(entry, { maxLength: 4 }),
        cnf: cnfText,
        exeHead: randomSector,
        length: fc.oneof(fc.constant(24 * SECTOR), fc.nat({ max: 64 * SECTOR })),
    })
    .map(d => {
        const pvd = new Uint8Array(SECTOR);
        pvd.set(text('\x01CD001'), 0);
        pvd.set(text(d.volumeId.padEnd(32).slice(0, 32)), 40);
        const view = new DataView(pvd.buffer);
        view.setUint32(158, d.rootLba, true);
        view.setUint32(166, d.rootSize, true);
        const dir = (entries: typeof d.root) =>
            Uint8Array.from(entries.flatMap(e => [...directoryEntry(e)]));
        const exe = new Uint8Array(0x900);
        exe.set(text('PS-X EXE'), 0);
        exe.set(d.exeHead, 0x10);
        return imageOf(
            [
                { at: 16 * SECTOR, bytes: pvd },
                { at: 17 * SECTOR, bytes: dir(d.root) },
                { at: 18 * SECTOR, bytes: text(d.cnf) },
                { at: 19 * SECTOR, bytes: dir(d.sub) },
                { at: 20 * SECTOR, bytes: exe },
            ],
            d.length,
        );
    });

/* an image whose folders and SYSTEM.CNF are laid out to be found: the boot file's folder is the
 * one whose size the image controls */
function reachable(d: { subSize: number; exeSize: number; bootDir: boolean }) {
    {
        const pvd = new Uint8Array(SECTOR);
        pvd.set(text('\x01CD001'), 0);
        const view = new DataView(pvd.buffer);
        view.setUint32(158, 17, true);
        view.setUint32(166, SECTOR, true);
        const cnf = text(
            d.bootDir ? 'BOOT = cdrom:\\SUB\\GAME.EXE;1\r\n' : 'BOOT = cdrom:\\GAME.EXE;1',
        );
        const root = Uint8Array.from([
            ...directoryEntry({ name: 'SYSTEM.CNF;1', lba: 18, size: cnf.length, dir: false }),
            ...directoryEntry({ name: 'SUB', lba: 19, size: d.subSize, dir: true }),
            ...directoryEntry({ name: 'GAME.EXE;1', lba: 20, size: d.exeSize, dir: false }),
        ]);
        const sub = directoryEntry({ name: 'GAME.EXE;1', lba: 20, size: d.exeSize, dir: false });
        const exe = new Uint8Array(0x900);
        exe.set(text('PS-X EXE'), 0);
        return imageOf(
            [
                { at: 16 * SECTOR, bytes: pvd },
                { at: 17 * SECTOR, bytes: root },
                { at: 18 * SECTOR, bytes: cnf },
                { at: 19 * SECTOR, bytes: sub },
                { at: 20 * SECTOR, bytes: exe },
            ],
            24 * SECTOR,
        );
    }
}
const reachableImage = fc
    .record({ subSize: uint32, exeSize: uint32, bootDir: fc.boolean() })
    .map(reachable);

function readOrError(read: ReadDiscSlice) {
    try {
        return readPsxDisc(read);
    } catch (error) {
        /* Recovered: the reader may refuse an image with an Error; anything else fails the test. */
        if (!(error instanceof Error)) throw error;
        return null;
    }
}

/* the build ids a result names: none for a null, so the check is a loop and not a branch */
const idsOf = (disc: PsxDisc | null): string[] => (disc === null ? [] : [psxBuildId(disc)]);

describe('regressions found by the properties', () => {
    it('never asks for a subfolder as large as the image says it is', () => {
        const image = reachable({ subSize: 0xffffffff, exeSize: 0x900, bootDir: true });
        expect(readPsxDisc(image.read)).toBeNull();
        expect(image.state.biggestRead).toBeLessThanOrEqual(MAX_READ_BYTES);
    });

    it('still reads a disc whose boot file is in a subfolder', () => {
        const image = reachable({ subSize: SECTOR, exeSize: 0x900, bootDir: true });
        expect(readPsxDisc(image.read)?.bootPath).toBe('SUB\\GAME.EXE');
    });

    it('refuses a BOOT path with no file name instead of naming the disc ""', () => {
        expect(() => bootPathToSerial('\\')).toThrow(Error);
    });
});

describe('readPsxDisc properties', () => {
    it(
        'returns null or a disc with a pinnable build id, within its read bound, for any layout',
        () => {
            fc.assert(
                fc.property(fc.oneof(discImage, reachableImage), image => {
                    const disc = readOrError(image.read);
                    expect(image.state.biggestRead).toBeLessThanOrEqual(MAX_READ_BYTES);
                    for (const id of idsOf(disc)) expect(id).toMatch(PSX_BUILD_ID);
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'returns null or throws an Error for arbitrary bytes',
        () => {
            fc.assert(
                fc.property(fc.uint8Array({ maxLength: 4096 }), bytes => {
                    const image = imageOf([{ at: 16 * SECTOR, bytes }], 32 * SECTOR);
                    const disc = readOrError(image.read);
                    expect(image.state.biggestRead).toBeLessThanOrEqual(MAX_READ_BYTES);
                    for (const id of idsOf(disc)) expect(id).toMatch(PSX_BUILD_ID);
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );
});

describe('parseSystemCnfBoot properties', () => {
    it(
        'returns null or a single-line path for any text, and a serial that pins a build',
        () => {
            fc.assert(
                fc.property(fc.oneof(fc.string({ maxLength: 200 }), cnfText), s => {
                    const boot = parseSystemCnfBoot(s);
                    if (boot === null) return;
                    expect(boot).not.toMatch(/[\r\n;]/);
                    expect(boot).toBe(boot.trim());
                    try {
                        expect(psxBuildId({ serial: bootPathToSerial(boot), exeCrc32: 0 })).toMatch(
                            PSX_BUILD_ID,
                        );
                    } catch (error) {
                        /* Recovered: a path with no file name is refused with an Error, which is
                         * what the property allows; any other failure is rethrown. */
                        if (!(error instanceof Error) || error.name === 'AssertionError')
                            throw error;
                    }
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'finishes on long runs of whitespace and separators',
        () => {
            fc.assert(
                fc.property(
                    fc.constantFrom(' ', '\t', '\r', '\n', '\\', '/', '='),
                    fc.integer({ min: 1000, max: 20000 }),
                    (unit, n) => {
                        expect(() => parseSystemCnfBoot(`BOOT${unit.repeat(n)}`)).not.toThrow();
                        expect(() => parseSystemCnfBoot(unit.repeat(n))).not.toThrow();
                    },
                ),
                { ...PARAMS, numRuns: 20 },
            );
        },
        TIMEOUT_MS,
    );
});
