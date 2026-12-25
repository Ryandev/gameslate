import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fuzzParameters } from '../../testing/fuzz-settings.js';
import { readXbox360Disc, XBOX360_BUILD_ID, xbox360BuildId } from './xbox360-disc.js';
import type { Xex } from './xex.js';
import { XDVDFS_PARTITION_OFFSETS, XDVDFS_SECTOR_BYTES, type ReadAt } from './xdvdfs.js';

/*
 * Property tests of the Xbox 360 disc reader. An image is a file the player picked, so the root
 * folder's place and size, an entry's place, the executable's size and its header's counts and
 * offsets are all untrusted: for any image `readXbox360Disc` returns null or an executable whose
 * build id has the shape a pack pins, or throws an Error, and no read it asks for is longer than
 * a folder or an executable's header (1 MiB). The image is built here from made-up bytes, never
 * from a game. Run counts and the seed come from the environment (`testing/fuzz-settings.ts`).
 */
const PARAMS = fuzzParameters();
const TIMEOUT_MS = 60_000;

const MAX_READ_BYTES = 1024 * 1024;
const SECTOR = XDVDFS_SECTOR_BYTES;

/** A sparse image; `state.biggestRead` is the longest read asked, and one past the bound is
 * answered empty without allocating it. */
function imageOf(regions: readonly { at: number; bytes: Uint8Array }[], length: number) {
    const state = { biggestRead: 0 };
    const read: ReadAt = (offset, size) => {
        state.biggestRead = Math.max(state.biggestRead, size);
        if (size > MAX_READ_BYTES || offset < 0 || offset >= length) return new Uint8Array(0);
        const end = Math.min(offset + size, length);
        const out = new Uint8Array(end - offset);
        for (const r of regions) {
            const from = Math.max(offset, r.at);
            const to = Math.min(end, r.at + r.bytes.length);
            if (from < to) out.set(r.bytes.subarray(from - r.at, to - r.at), from - offset);
        }
        return out;
    };
    return { read, state };
}

const text = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0) & 0xff);
const be32 = (view: DataView, at: number, value: number) => view.setUint32(at, value, false);

const u32 = fc.oneof(
    fc.nat({ max: 64 }),
    fc.constantFrom(0, 0xffff, 0x7fffffff, 0xffffffff),
    fc.integer({ min: 0, max: 0xffffffff }),
);

/** An XEX2 header with optional headers whose keys, values and counts are the image's own */
const xexHeader = fc
    .record({
        magic: fc.oneof(fc.constant(0x58455832), u32),
        size: fc.oneof(fc.constantFrom(0, 0x10, 0x18, 0x100, 0x400), u32),
        securityInfo: u32,
        count: fc.oneof(fc.nat({ max: 5 }), u32),
        options: fc.array(
            fc.tuple(
                fc.constantFrom(0x00040006, 0x00018002, 0x00010201, 0x12345),
                fc.oneof(fc.nat({ max: 0x500 }), u32),
            ),
            { maxLength: 5 },
        ),
        body: fc.uint8Array({ minLength: 0x400, maxLength: 0x400 }),
    })
    .map(d => {
        const out = Uint8Array.from(d.body);
        const view = new DataView(out.buffer);
        be32(view, 0, d.magic);
        be32(view, 8, d.size);
        be32(view, 0x10, d.securityInfo);
        be32(view, 0x14, d.count);
        d.options.forEach(([key, value], i) => {
            be32(view, 0x18 + i * 8, key);
            be32(view, 0x1c + i * 8, value);
        });
        return out;
    });

const entry = (name: string, links: [number, number], where: { sector: number; size: number }) => {
    const [left, right] = links;
    const { sector, size } = where;
    const out = new Uint8Array(14 + name.length + 2);
    const view = new DataView(out.buffer);
    view.setUint16(0, left, true);
    view.setUint16(2, right, true);
    view.setUint32(4, sector, true);
    view.setUint32(8, size, true);
    out[13] = name.length;
    out.set(text(name), 14);
    return out;
};

const xboxImage = fc
    .record({
        partition: fc.constantFrom(...XDVDFS_PARTITION_OFFSETS.slice(0, 3)),
        rootSector: fc.oneof(fc.constant(33), u32),
        rootBytes: fc.oneof(fc.constant(64), u32),
        exeSector: fc.oneof(fc.constant(34), u32),
        exeSize: fc.oneof(fc.constant(0x400), u32),
        name: fc.constantFrom('default.xex', 'DEFAULT.XEX', 'other.xex'),
        links: fc.tuple(fc.nat({ max: 20 }), fc.nat({ max: 20 })),
        xex: xexHeader,
        length: fc.oneof(fc.constant(0x40000), fc.nat({ max: 0x60000 })),
    })
    .map(d => {
        const descriptor = new Uint8Array(28);
        descriptor.set(text('MICROSOFT*XBOX*MEDIA'), 0);
        const view = new DataView(descriptor.buffer);
        view.setUint32(20, d.rootSector, true);
        view.setUint32(24, d.rootBytes, true);
        const root = Uint8Array.from([
            ...entry(d.name, d.links, { sector: d.exeSector, size: d.exeSize }),
            ...new Uint8Array(64),
        ]);
        return imageOf(
            [
                { at: d.partition + 32 * SECTOR, bytes: descriptor },
                { at: d.partition + d.rootSector * SECTOR, bytes: root },
                { at: d.partition + d.exeSector * SECTOR, bytes: d.xex },
            ],
            d.length,
        );
    });

function readOrError(read: ReadAt) {
    try {
        return readXbox360Disc(read);
    } catch (error) {
        /* Recovered: an image the reader can't make sense of is refused with an Error, which the
         * property allows; anything else fails the test. */
        if (!(error instanceof Error)) throw error;
        return null;
    }
}

/* the build ids a result names: none for a null, so the check is a loop and not a branch */
const idsOf = (xex: Xex | null): string[] => (xex === null ? [] : [xbox360BuildId(xex)]);

function outcomeOf(read: ReadAt): 'executable' | 'null' | 'threw' {
    try {
        return readXbox360Disc(read) === null ? 'null' : 'executable';
    } catch (error) {
        /* Recovered: only the kind of answer is wanted; a non-Error throw fails the test. */
        if (!(error instanceof Error)) throw error;
        return 'threw';
    }
}

describe('readXbox360Disc properties', () => {
    it(
        'returns null, throws an Error, or names an executable with a pinnable build id',
        () => {
            fc.assert(
                fc.property(xboxImage, image => {
                    const xex = readOrError(image.read);
                    expect(image.state.biggestRead).toBeLessThanOrEqual(MAX_READ_BYTES);
                    for (const id of idsOf(xex)) expect(id).toMatch(XBOX360_BUILD_ID);
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'returns null or throws an Error for arbitrary bytes, within the read bound',
        () => {
            fc.assert(
                fc.property(fc.uint8Array({ maxLength: 4096 }), fc.nat({ max: 3 }), (bytes, p) => {
                    const at = (XDVDFS_PARTITION_OFFSETS[p] ?? 0) + 32 * SECTOR;
                    const image = imageOf([{ at, bytes }], at + 0x10000);
                    const xex = readOrError(image.read);
                    expect(image.state.biggestRead).toBeLessThanOrEqual(MAX_READ_BYTES);
                    for (const id of idsOf(xex)) expect(id).toMatch(XBOX360_BUILD_ID);
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'never answers null for a disc whose default.xex starts as an XEX2 file',
        () => {
            fc.assert(
                fc.property(
                    fc.record({ size: fc.nat({ max: 0x30 }), body: xexHeader }),
                    ({ size, body }) => {
                        const descriptor = new Uint8Array(28);
                        descriptor.set(text('MICROSOFT*XBOX*MEDIA'), 0);
                        const dv = new DataView(descriptor.buffer);
                        dv.setUint32(20, 33, true);
                        dv.setUint32(24, 64, true);
                        const root = Uint8Array.from([
                            ...entry('default.xex', [0, 0], { sector: 34, size: 0x400 }),
                            ...new Uint8Array(64),
                        ]);
                        const xex = Uint8Array.from(body);
                        be32(new DataView(xex.buffer), 0, 0x58455832);
                        be32(new DataView(xex.buffer), 8, size);
                        const image = imageOf(
                            [
                                { at: 32 * SECTOR, bytes: descriptor },
                                { at: 33 * SECTOR, bytes: root },
                                { at: 34 * SECTOR, bytes: xex },
                            ],
                            0x40000,
                        );
                        /* a disc that is one but can't be named is said (a throw), never "no game" */
                        expect(outcomeOf(image.read)).not.toBe('null');
                    },
                ),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );
});
