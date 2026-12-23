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

    /* found by png.fuzz.test.ts (#232): the size was used before the pixels were checked. A plugin
     * can't reach these sizes (the asset writer and the wire schema refuse them first): the guard
     * is a second line of defence. */
    it.each([
        {
            name: 'a fractional height',
            width: 0,
            height: 0.5,
            length: 0,
            message: /not whole numbers/,
        },
        {
            name: 'a fractional height whose pixels match (2 x 1.5 = 12 bytes)',
            width: 2,
            height: 1.5,
            length: 12,
            message: /not whole numbers/,
        },
        {
            name: 'a size no pixels back',
            width: 1000,
            height: 1000,
            length: 0,
            message: /needs 4000000 bytes of pixels, got 0/,
        },
        {
            name: 'a zero width with a huge height (2 GB and 2^31 rows)',
            width: 0,
            height: 0x7fffffff,
            length: 0,
            message: /out of range/,
        },
        {
            name: 'a size past a u32',
            width: 0x100000000,
            height: 1,
            length: 0,
            message: /out of range/,
        },
    ])('refuses $name', ({ width, height, length, message }) => {
        expect(() => encodePng({ width, height, pixels: new Uint8Array(length) })).toThrow(message);
    });
});
