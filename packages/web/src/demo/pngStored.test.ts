import { crc32, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodePngStored } from './pngStored.js';

/* reads back what the encoder wrote, with Node's own zlib, so the test is not the encoder's mirror */
function decode(png: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
    const view = new DataView(png.buffer, png.byteOffset);
    const idat: Uint8Array[] = [];
    let width = 0;
    let height = 0;
    for (let at = 8; at < png.length;) {
        const length = view.getUint32(at);
        const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
        const data = png.subarray(at + 8, at + 8 + length);
        if (type === 'IHDR') {
            width = new DataView(data.buffer, data.byteOffset).getUint32(0);
            height = new DataView(data.buffer, data.byteOffset).getUint32(4);
        }
        if (type === 'IDAT') idat.push(data);
        at += 12 + length;
    }
    const raw = inflateSync(Buffer.concat(idat));
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        rgba.set(raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4);
    }
    return { width, height, rgba };
}

describe('the demo PNG encoder', () => {
    it('DEMO-07: writes a PNG that decodes to the same pixels, across several stored blocks', () => {
        const width = 200;
        const height = 120;
        const pixels = new Uint8Array(width * height * 4).map((_, i) => (i * 7) % 251);
        const back = decode(encodePngStored({ width, height, pixels }));
        expect(back.width).toBe(width);
        expect(back.height).toBe(height);
        expect(back.rgba).toEqual(pixels);
    });
    it('DEMO-07: a 1x1 image works', () => {
        const pixels = new Uint8Array([1, 2, 3, 4]);
        expect(decode(encodePngStored({ width: 1, height: 1, pixels })).rgba).toEqual(pixels);
    });

    it("DEMO-07: the file is a whole PNG: signature, IHDR 8-bit RGBA, each chunk's CRC, filter 0 on every row, IEND last", () => {
        const width = 5;
        const height = 3;
        const png = encodePngStored({ width, height, pixels: new Uint8Array(width * height * 4) });
        expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
        const view = new DataView(png.buffer, png.byteOffset);
        const types: string[] = [];
        const idat: Uint8Array[] = [];
        let at = 8;
        while (at < png.length) {
            const length = view.getUint32(at);
            const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
            const data = png.subarray(at + 8, at + 8 + length);
            expect(view.getUint32(at + 8 + length), `${type}'s CRC`).toBe(
                crc32(png.subarray(at + 4, at + 8 + length)),
            );
            if (type === 'IHDR') {
                expect(length).toBe(13);
                const ihdr = new DataView(data.buffer, data.byteOffset);
                expect([ihdr.getUint32(0), ihdr.getUint32(4)]).toEqual([width, height]);
                /* bit depth 8, colour type 6 (RGBA), compression 0, filter 0, interlace 0 */
                expect([...data.subarray(8)]).toEqual([8, 6, 0, 0, 0]);
            }
            if (type === 'IDAT') idat.push(data);
            types.push(type);
            at += 12 + length;
        }
        expect(at).toBe(png.length);
        expect(types[0]).toBe('IHDR');
        expect(types.at(-1)).toBe('IEND');
        const raw = inflateSync(Buffer.concat(idat));
        expect(raw.length).toBe(height * (1 + width * 4));
        for (let y = 0; y < height; y++) expect(raw[y * (1 + width * 4)]).toBe(0);
    });
});
