import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodePng, type Rgba } from './png.js';

describe('encodePng', () => {
    it('writes a valid RGBA PNG whose pixels round-trip', () => {
        const img: Rgba = {
            width: 2,
            height: 1,
            pixels: Uint8Array.from([1, 2, 3, 255, 4, 5, 6, 128]),
        };
        const png = encodePng(img);
        expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
        expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([2, 1, 6]);
        const idatLength = png.readUInt32BE(33);
        const raw = inflateSync(png.subarray(41, 41 + idatLength));
        expect([...raw]).toEqual([0, 1, 2, 3, 255, 4, 5, 6, 128]);
    });

    /* found by png.fuzz.test.ts (#232): the size was used before the pixels were checked */
    it.each([
        ['a fractional height', 0, 0.5, 0],
        ['a size no pixels back', 1000, 1000, 0],
        ['a zero width with a huge height (2 GB and 2^31 rows)', 0, 0x7fffffff, 0],
        ['a size past a u32', 0x100000000, 1, 0],
    ])('refuses %s', (_name, width, height, length) => {
        expect(() => encodePng({ width, height, pixels: new Uint8Array(length) })).toThrow(Error);
    });
});
