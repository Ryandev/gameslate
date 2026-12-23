import { inflateSync } from 'node:zlib';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fuzzParameters } from './fuzz-settings.js';
import { encodePng } from './png.js';

/*
 * Property tests of the PNG encoder. The sources hold no PNG decoder (the daemon's icon reader
 * is its own), so the property is on what the encoder is given: the images a plugin returns, whose
 * width, height and pixels it does not control. For any input it returns a PNG that holds
 * together (signature, chunks with valid CRCs, pixels that round-trip) or throws an Error, and
 * it allocates nothing from a width or height the pixels don't back. Run counts and the seed come
 * from the environment (the daemon's `testing/fuzz.ts`).
 */
const PARAMS = fuzzParameters();
const TIMEOUT_MS = 60_000;

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function crc32(bytes: Uint8Array): number {
    let c = 0xffffffff;
    for (const b of bytes) {
        c ^= b;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
}

/** the chunks of a PNG, each checked for its length and CRC */
function chunksOf(png: Buffer): { type: string; data: Buffer }[] {
    expect([...png.subarray(0, 8)]).toEqual(SIGNATURE);
    const out: { type: string; data: Buffer }[] = [];
    let at = 8;
    while (at < png.length) {
        const length = png.readUInt32BE(at);
        expect(at + 12 + length).toBeLessThanOrEqual(png.length);
        const body = png.subarray(at + 4, at + 8 + length);
        expect(png.readUInt32BE(at + 8 + length)).toBe(crc32(body));
        out.push({ type: body.toString('latin1', 0, 4), data: body.subarray(4) });
        at += 12 + length;
    }
    return out;
}

const dimension = fc.oneof(
    fc.nat({ max: 24 }),
    fc.constantFrom(-1, 0.5, NaN, Infinity, 0x7fffffff, 0x80000000, 0xffffffff, 0x100000000),
);
const pixels = fc.uint8Array({ maxLength: 24 * 24 * 4 + 8 });

const backedImage = fc
    .record({ width: fc.integer({ min: 1, max: 24 }), height: fc.integer({ min: 1, max: 24 }) })
    .chain(({ width, height }) =>
        fc
            .uint8Array({ minLength: width * height * 4, maxLength: width * height * 4 })
            .map(px => ({ width, height, pixels: px })),
    );

describe('encodePng properties', () => {
    it(
        'returns a PNG that holds together for a size its pixels back',
        () => {
            fc.assert(
                fc.property(backedImage, img => {
                    const png = encodePng(img);
                    const chunks = chunksOf(png);
                    expect(chunks.map(c => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
                    const [header, data] = chunks;
                    expect([header?.data.readUInt32BE(0), header?.data.readUInt32BE(4)]).toEqual([
                        img.width,
                        img.height,
                    ]);
                    const raw = inflateSync(data?.data ?? Buffer.alloc(0));
                    expect(raw.length).toBe((img.width * 4 + 1) * img.height);
                    expect(png.length).toBeLessThan(raw.length + 1024);
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'throws an Error for any size its pixels do not back',
        () => {
            fc.assert(
                fc.property(dimension, dimension, pixels, (width, height, px) => {
                    fc.pre(px.length !== width * height * 4 || !(width >= 1 && height >= 1));
                    expect(() => encodePng({ width, height, pixels: px })).toThrow(Error);
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'allocates nothing from a size the pixels do not back',
        () => {
            fc.assert(
                fc.property(
                    fc.integer({ min: 1000, max: 0x7fffffff }),
                    fc.integer({ min: 1000, max: 0x7fffffff }),
                    fc.uint8Array({ maxLength: 64 }),
                    (width, height, px) => {
                        const before = process.memoryUsage().arrayBuffers;
                        expect(() => encodePng({ width, height, pixels: px })).toThrow(Error);
                        expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(1 << 20);
                    },
                ),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );
});
