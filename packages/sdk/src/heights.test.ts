import { describe, expect, it } from 'vitest';
import {
    HEIGHTS_MAX_ABS,
    HEIGHTS_MAX_BYTES,
    HEIGHTS_MAX_TRIANGLES,
    HEIGHTS_MAX_WALLS,
    decodeHeights,
    encodeHeights,
    heightsProblem,
} from './heights.js';

/* A tiny height grid by hand: one square of two triangles, a ramp from 0 to 100, and one wall. */
const square: number[][] = [
    [0, 0, 0, 10, 0, 0, 0, 10, 100],
    [10, 0, 0, 10, 10, 100, 0, 10, 100],
];
const wall: number[][] = [[0, 0, 10, 0, 0, 50]];

const header = (version: number, triangles: number, walls: number, length: number): Uint8Array => {
    const out = new Uint8Array(length);
    out.set([...'GSHT'].map(c => c.charCodeAt(0)));
    const v = new DataView(out.buffer);
    v.setUint32(4, version, true);
    v.setUint32(8, triangles, true);
    v.setUint32(12, walls, true);
    return out;
};

const good = () => encodeHeights({ triangles: square, walls: wall });
const withFloat = (bytes: Uint8Array, offset: number, value: number): Uint8Array => {
    const out = bytes.slice();
    new DataView(out.buffer).setFloat32(offset, value, true);
    return out;
};
const firstTriangle = 16;
const firstWall = 16 + 2 * 36;

describe('MAP-73, MAP-77: heightsProblem refuses a damaged heights file, with the reason', () => {
    it('takes a hand-made grid', () => {
        expect(heightsProblem(good())).toBeNull();
        expect(heightsProblem(encodeHeights({ triangles: [], walls: [] }))).toBeNull();
    });

    it.each<[string, () => Uint8Array, RegExp]>([
        ['no bytes', () => new Uint8Array(0), /shorter than a heights header/],
        ['a header cut short', () => good().subarray(0, 15), /shorter than a heights header/],
        ['another magic', () => header(1, 0, 0, 16).fill(0x45, 0, 4), /not heights data/],
        ['version 3', () => header(3, 0, 0, 20), /not heights version 1 or 2/],
        ['version 0', () => header(0, 0, 0, 16), /not heights version 1/],
        ['truncated in the triangles', () => good().subarray(0, 16 + 40), /length doesn't match/],
        [
            'truncated by one byte',
            () => good().subarray(0, good().length - 1),
            /length doesn't match/,
        ],
        ['trailing bytes', () => new Uint8Array([...good(), 0]), /length doesn't match/],
        [
            'counts for more than the bytes hold',
            () => header(1, 5, 5, 16 + 36),
            /length doesn't match/,
        ],
        [
            'more triangles than the limit, with the bytes to match',
            () => header(1, HEIGHTS_MAX_TRIANGLES + 1, 0, 16 + (HEIGHTS_MAX_TRIANGLES + 1) * 36),
            /more than 100000 triangles/,
        ],
        [
            'more walls than the limit, with the bytes to match',
            () => header(1, 0, HEIGHTS_MAX_WALLS + 1, 16 + (HEIGHTS_MAX_WALLS + 1) * 24),
            /more than 100000 walls/,
        ],
        [
            'a count of 4 billion (a length that would overflow if trusted)',
            () => header(1, 0xffffffff, 0xffffffff, 16),
            /more than 100000 triangles/,
        ],
        [
            'a NaN x',
            () => withFloat(good(), firstTriangle, NaN),
            /triangle 0 has a number that isn't finite/,
        ],
        ['an infinite height', () => withFloat(good(), firstTriangle + 8, Infinity), /triangle 0/],
        [
            'a negative infinite y in the second triangle',
            () => withFloat(good(), firstTriangle + 36 + 4, -Infinity),
            /triangle 1/,
        ],
        [
            'a huge height',
            () => withFloat(good(), firstTriangle + 8, HEIGHTS_MAX_ABS * 2),
            /triangle 0/,
        ],
        [
            'a NaN wall end',
            () => withFloat(good(), firstWall + 8, NaN),
            /wall 0 has a number that isn't finite/,
        ],
        [
            'a wall whose bottom is above its top',
            () => withFloat(good(), firstWall + 16, 60),
            /wall 0: bottom is above its top/,
        ],
    ])('refuses %s', (_what, bytes, reason) => {
        expect(heightsProblem(bytes())).toMatch(reason);
    });

    it('takes the largest plan the limits allow', () => {
        const triangles = Array.from({ length: HEIGHTS_MAX_TRIANGLES }, () => square[0] ?? []);
        const walls = Array.from({ length: HEIGHTS_MAX_WALLS }, () => wall[0] ?? []);
        const largest = encodeHeights({ triangles, walls });
        expect(heightsProblem(largest)).toBeNull();
        expect(largest.length).toBe(HEIGHTS_MAX_BYTES);
    });
});

describe('MAP-77: decodeHeights reads what heightsProblem passed, and nothing else', () => {
    it('reads each triangle and wall back, whatever the bytes sit at in their buffer', () => {
        const odd = new Uint8Array(good().length + 3);
        odd.set(good(), 3);
        const decoded = decodeHeights(odd.subarray(3));
        expect(Array.from(decoded.triangles)).toEqual(square.flat());
        expect(Array.from(decoded.walls)).toEqual(wall.flat());
    });

    it('throws the problem for damaged bytes', () => {
        expect(() => decodeHeights(good().subarray(0, 30))).toThrow(/heights/);
    });
});

describe('encodeHeights', () => {
    it('refuses a triangle or wall of the wrong size', () => {
        expect(() => encodeHeights({ triangles: [[1, 2, 3]], walls: [] })).toThrow(/9 numbers/);
        expect(() => encodeHeights({ triangles: [], walls: [[1, 2]] })).toThrow(/6 numbers/);
    });
});
