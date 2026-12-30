import { encodePng } from '@mabelguide/sources';
import { describe, expect, it } from 'vitest';
import { pngOfIco } from './ico.js';
import { ICON_SIDE, iconFromBytes, scaleToIcon } from './icon-image.js';
import { decodePng } from './png-decode.js';
import { chunk, makeIco, makePng } from './png-fixtures.js';

const solid = (side: number, rgba: number[]) =>
    encodePng({
        width: side,
        height: side,
        pixels: Uint8Array.from(
            Array(side * side)
                .fill(rgba)
                .flat(),
        ),
    });

describe('pngOfIco', () => {
    it('GUIDES-19: takes the largest PNG image in an ICO', () => {
        const small = solid(16, [255, 0, 0, 255]);
        const big = solid(32, [0, 0, 255, 255]);
        const ico = makeIco([
            { side: 16, data: small },
            { side: 32, data: big },
        ]);
        expect(Buffer.from(pngOfIco(ico) ?? []).equals(big)).toBe(true);
    });

    it('GUIDES-19: an ICO of bitmap images only has none', () => {
        const bmp = Buffer.concat([Buffer.from([40, 0, 0, 0]), Buffer.alloc(60)]);
        expect(pngOfIco(makeIco([{ side: 16, data: bmp }]))).toBeNull();
    });

    it('GUIDES-19: not an ICO, too short, or an entry that points past the file', () => {
        expect(pngOfIco(Buffer.from('hello'))).toBeNull();
        expect(pngOfIco(Buffer.alloc(0))).toBeNull();
        const ico = makeIco([{ side: 16, data: solid(16, [1, 2, 3, 255]) }]);
        ico.writeUInt32LE(0xffffff, 6 + 12);
        expect(pngOfIco(ico)).toBeNull();
        const long = makeIco([{ side: 16, data: solid(16, [1, 2, 3, 255]) }]);
        long.writeUInt32LE(0xfffffff0, 6 + 8);
        expect(pngOfIco(long)).toBeNull();
    });

    it('GUIDES-19: an entry count past the file is read as far as the file goes', () => {
        const ico = makeIco([{ side: 16, data: solid(16, [1, 2, 3, 255]) }]);
        ico.writeUInt16LE(60000, 4);
        expect(pngOfIco(ico)).not.toBeNull();
    });
});

describe('pngOfIco: sizes and limits', () => {
    const pngAt = (side: number) => solid(side, [1, 2, 3, 255]);

    it('GUIDES-19: an entry whose width byte is 0 is 256 wide, the largest', () => {
        const small = pngAt(16);
        const big = pngAt(32);
        /* the second entry says 0: 256 pixels, so it wins though its file is not larger */
        const ico = makeIco([
            { side: 100, data: small },
            { side: 256, data: big },
        ]);
        expect(Buffer.from(pngOfIco(ico) ?? []).equals(big)).toBe(true);
    });

    it('GUIDES-19: reads at most 32 entries: a PNG in the 33rd is not looked for', () => {
        const filler = Buffer.concat([Buffer.from([40, 0, 0, 0]), Buffer.alloc(8)]);
        const entries = (pngIndex: number) =>
            Array.from({ length: 33 }, (_, i) => ({
                side: 16,
                data: i === pngIndex ? pngAt(16) : filler,
            }));
        expect(pngOfIco(makeIco(entries(31)))).not.toBeNull();
        expect(pngOfIco(makeIco(entries(32)))).toBeNull();
    });
});

describe('iconFromBytes', () => {
    const decoded = (png: Buffer) => {
        const r = decodePng(png);
        if (!r.ok) throw new Error(r.problem);
        return r.image;
    };

    it('GUIDES-12: makes a 64-pixel square PNG from a PNG, a larger one, and an ICO', () => {
        for (const bytes of [
            solid(16, [9, 9, 9, 255]),
            solid(200, [9, 9, 9, 255]),
            makeIco([{ side: 16, data: solid(16, [9, 9, 9, 255]) }]),
        ]) {
            const r = iconFromBytes(bytes);
            expect(r.ok).toBe(true);
            if (!r.ok) continue;
            const img = decoded(r.png);
            expect([img.width, img.height]).toEqual([ICON_SIDE, ICON_SIDE]);
            expect(Array.from(img.pixels.subarray(0, 4))).toEqual([9, 9, 9, 255]);
        }
    });

    it('GUIDES-12: keeps only the picture: text chunks and other bytes of the site’s file are gone', () => {
        const secret = 'session=hunter2';
        const withText = makePng({
            width: 2,
            height: 2,
            extra: [chunk('tEXt', Buffer.from(`Comment\0${secret}`))],
        });
        expect(withText.includes(secret)).toBe(true);
        const r = iconFromBytes(Buffer.concat([withText]));
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.png.includes(secret)).toBe(false);
    });

    it('GUIDES-12: refuses what is not a PNG or an ICO with one, and an icon that is not square', () => {
        expect(iconFromBytes(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')).ok).toBe(
            false,
        );
        expect(iconFromBytes(Buffer.from('GIF89a')).ok).toBe(false);
        const wide = iconFromBytes(makePng({ width: 4, height: 2 }));
        expect(wide.ok).toBe(false);
        if (!wide.ok) expect(wide.problem).toMatch(/square/);
    });

    it('GUIDES-12: says why a damaged PNG is refused', () => {
        const r = iconFromBytes(makePng({ width: 2, height: 2, interlace: 1 }));
        expect(r).toMatchObject({ ok: false, problem: expect.stringMatching(/interlaced/) });
    });
});

describe('scaleToIcon', () => {
    it('GUIDES-12: averages what each output pixel covers', () => {
        const pixels = Uint8Array.from(
            Array.from({ length: 128 * 128 }, (_, i) =>
                Math.floor(i / 128) % 2 === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255],
            ).flat(),
        );
        const out = scaleToIcon({ width: 128, height: 128, pixels });
        expect(out.pixels[0]).toBeGreaterThan(120);
        expect(out.pixels[0]).toBeLessThan(135);
    });

    it('GUIDES-12: a clear pixel’s hidden colour does not bleed into its neighbours', () => {
        const px = [255, 0, 0, 0, 0, 0, 255, 255];
        const wide = new Uint8Array(128 * 128 * 4);
        for (let i = 0; i < 128 * 128; i++)
            wide.set(i % 2 === 0 ? px.slice(0, 4) : px.slice(4), i * 4);
        const out = scaleToIcon({ width: 128, height: 128, pixels: wide });
        expect([out.pixels[0], out.pixels[1], out.pixels[2]]).toEqual([0, 0, 255]);
        expect(out.pixels[3]).toBeGreaterThan(100);
        expect(out.pixels[3]).toBeLessThan(160);
    });
});
