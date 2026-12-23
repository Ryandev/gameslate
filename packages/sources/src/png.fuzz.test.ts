import { inflateSync } from 'node:zlib';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fuzzParameters } from './testing/fuzz-settings.js';
import { encodePng } from './png.js';

/*
 * Property tests of the PNG encoder. The sources hold no PNG decoder (the daemon's icon reader
 * is its own), so the property is on what the encoder is given: the images a plugin returns, whose
 * width, height and pixels it does not control. For any input it returns a PNG that holds
 * together (signature, chunks with valid CRCs, pixels that round-trip, read back from a view at an offset too) or throws an Error, and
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
    fc.constantFrom(-1, 0.5, 1.5, NaN, Infinity, 0x7fffffff, 0x80000000, 0xffffffff, 0x100000000),
);
const pixels = fc.uint8Array({ maxLength: 24 * 24 * 4 + 8 });
/* the pixels for a size: free, or exactly that many bytes, so a whole size that its pixels back
 * and a fractional one that they seem to back (2 x 1.5) are both tried */
const pixelsFor = (width: number, height: number): fc.Arbitrary<Uint8Array> => {
    const n = width * height * 4;
    return Number.isSafeInteger(n) && n >= 0 && n <= 24 * 24 * 4
        ? fc.oneof(pixels, fc.uint8Array({ minLength: n, maxLength: n }))
        : pixels;
};
const sizedInput = fc
    .tuple(dimension, dimension)
    .chain(([width, height]) =>
        pixelsFor(width, height).map(px => ({ width, height, pixels: px })),
    );

/* the pixels are a view into a larger buffer, at an offset, as a plugin's may be */
const backedImage = fc
    .record({ width: fc.integer({ min: 1, max: 24 }), height: fc.integer({ min: 1, max: 24 }) })
    .chain(({ width, height }) =>
        fc
            .tuple(
                fc.nat({ max: 8 }),
                fc.uint8Array({ minLength: width * height * 4, maxLength: width * height * 4 }),
            )
            .map(([offset, px]) => {
                const big = new Uint8Array(offset + px.length + 3);
                big.set(px, offset);
                return { width, height, pixels: big.subarray(offset, offset + px.length) };
            }),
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
                    const stride = img.width * 4;
                    for (let y = 0; y < img.height; y++) {
                        const row = raw.subarray(y * (stride + 1), (y + 1) * (stride + 1));
                        expect(row[0]).toBe(0);
                        expect([...row.subarray(1)]).toEqual([
                            ...img.pixels.subarray(y * stride, (y + 1) * stride),
                        ]);
                    }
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
                fc.property(sizedInput, img => {
                    const whole =
                        Number.isSafeInteger(img.width) && Number.isSafeInteger(img.height);
                    fc.pre(
                        !whole ||
                            img.pixels.length !== img.width * img.height * 4 ||
                            !(img.width >= 1 && img.height >= 1),
                    );
                    expect(() => encodePng(img)).toThrow(Error);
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
