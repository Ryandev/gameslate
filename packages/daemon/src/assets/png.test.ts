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
});
