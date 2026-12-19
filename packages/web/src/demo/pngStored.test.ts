import { inflateSync } from 'node:zlib';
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
});
