import { deflateSync, inflateSync } from 'node:zlib';
import { encodePng } from '@mabelguide/sources';
import { describe, expect, it } from 'vitest';
import { chunk, filteredRows, makePng, rawRows, SIGNATURE } from './png-fixtures.js';
import { decodePng, ICON_MAX_FILE_BYTES, ICON_MAX_SIDE, type Inflate } from './png-decode.js';

const pixelsOf = (bytes: Uint8Array) => {
    const r = decodePng(bytes);
    if (!r.ok) throw new Error(r.problem);
    return Array.from(r.image.pixels);
};
const problemOf = (bytes: Uint8Array) => {
    const r = decodePng(bytes);
    return r.ok ? null : r.problem;
};

describe('decodePng reads each colour format', () => {
    it('GUIDES-19: RGBA, as the core writes it', () => {
        const src = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
        expect(pixelsOf(encodePng({ width: 2, height: 2, pixels: src }))).toEqual(Array.from(src));
    });

    it.each([1, 2, 3, 4])('GUIDES-19: RGBA under filter %i', filter => {
        const rows = [
            [10, 20, 30, 255, 40, 50, 60, 128],
            [70, 80, 90, 0, 100, 110, 120, 255],
        ];
        const png = makePng({ width: 2, height: 2, raw: filteredRows(rows, filter, 4) });
        expect(pixelsOf(png)).toEqual(rows.flat());
    });

    it('GUIDES-19: RGB gets full alpha', () => {
        const png = makePng({ width: 1, height: 1, colorType: 2, raw: rawRows([[9, 8, 7]]) });
        expect(pixelsOf(png)).toEqual([9, 8, 7, 255]);
    });

    it('GUIDES-19: 16-bit samples keep their high byte', () => {
        const png = makePng({
            width: 1,
            height: 1,
            colorType: 6,
            depth: 16,
            raw: rawRows([[200, 1, 100, 2, 50, 3, 25, 4]]),
        });
        expect(pixelsOf(png)).toEqual([200, 100, 50, 25]);
    });

    it('GUIDES-19: grey and grey with alpha', () => {
        expect(
            pixelsOf(makePng({ width: 1, height: 1, colorType: 0, raw: rawRows([[77]]) })),
        ).toEqual([77, 77, 77, 255]);
        expect(
            pixelsOf(makePng({ width: 1, height: 1, colorType: 4, raw: rawRows([[77, 33]]) })),
        ).toEqual([77, 77, 77, 33]);
    });

    it('GUIDES-19: 1-bit grey is stretched to black and white', () => {
        const png = makePng({
            width: 4,
            height: 1,
            colorType: 0,
            depth: 1,
            raw: rawRows([[0b10100000]]),
        });
        expect(pixelsOf(png)).toEqual([
            255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255,
        ]);
    });

    it('GUIDES-19: a palette, 2 bits a pixel, with its transparency', () => {
        const png = makePng({
            width: 3,
            height: 1,
            colorType: 3,
            depth: 2,
            palette: [255, 0, 0, 0, 255, 0, 0, 0, 255],
            trns: [128, 255],
            raw: rawRows([[0b00011000]]),
        });
        expect(pixelsOf(png)).toEqual([255, 0, 0, 128, 0, 255, 0, 255, 0, 0, 255, 255]);
    });

    it('GUIDES-19: ignores chunks it does not need', () => {
        const png = makePng({
            width: 1,
            height: 1,
            extra: [chunk('tEXt', Buffer.from('Comment\0hello'))],
        });
        expect(pixelsOf(png)).toEqual([0, 0, 0, 0]);
    });
});

describe('decodePng: more formats and filters', () => {
    it.each([1, 2, 3, 4])('GUIDES-19: RGB 8-bit under filter %i', filter => {
        const rows = [
            [10, 20, 30, 40, 50, 60],
            [70, 80, 90, 100, 110, 120],
        ];
        const png = makePng({
            width: 2,
            height: 2,
            colorType: 2,
            raw: filteredRows(rows, filter, 3),
        });
        expect(pixelsOf(png)).toEqual([
            10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255,
        ]);
    });

    it.each([1, 2, 3, 4])('GUIDES-19: 16-bit RGBA under filter %i', filter => {
        const rows = [
            [200, 1, 100, 2, 50, 3, 25, 4],
            [10, 9, 20, 8, 30, 7, 40, 6],
        ];
        const png = makePng({ width: 1, height: 2, depth: 16, raw: filteredRows(rows, filter, 8) });
        expect(pixelsOf(png)).toEqual([200, 100, 50, 25, 10, 20, 30, 40]);
    });

    it.each([1, 2, 3, 4])('GUIDES-19: 1-bit grey under filter %i', filter => {
        const rows = [[0b10100000], [0b01010000]];
        const png = makePng({
            width: 4,
            height: 2,
            colorType: 0,
            depth: 1,
            raw: filteredRows(rows, filter, 1),
        });
        const white = [255, 255, 255, 255];
        const black = [0, 0, 0, 255];
        expect(pixelsOf(png)).toEqual([
            ...white,
            ...black,
            ...white,
            ...black,
            ...black,
            ...white,
            ...black,
            ...white,
        ]);
    });

    it('GUIDES-19: a grey pixel of the colour key is clear, the rest solid', () => {
        const png = makePng({
            width: 2,
            height: 1,
            colorType: 0,
            trns: [0, 77],
            raw: rawRows([[77, 78]]),
        });
        expect(pixelsOf(png)).toEqual([77, 77, 77, 0, 78, 78, 78, 255]);
    });

    it('GUIDES-19: an RGB pixel of the colour key is clear only when all three match', () => {
        const png = makePng({
            width: 3,
            height: 1,
            colorType: 2,
            trns: [0, 10, 0, 20, 0, 30],
            raw: rawRows([[10, 20, 30, 10, 20, 31, 11, 20, 30]]),
        });
        expect(pixelsOf(png)).toEqual([10, 20, 30, 0, 10, 20, 31, 255, 11, 20, 30, 255]);
    });

    it('GUIDES-19: a 16-bit colour key compares all 16 bits', () => {
        const png = makePng({
            width: 2,
            height: 1,
            colorType: 0,
            depth: 16,
            trns: [0x12, 0x34],
            raw: rawRows([[0x12, 0x34, 0x12, 0x35]]),
        });
        expect(pixelsOf(png)).toEqual([0x12, 0x12, 0x12, 0, 0x12, 0x12, 0x12, 255]);
    });
});

describe('decodePng refuses what it cannot read exactly', () => {
    const ok = () => makePng({ width: 2, height: 2 });

    it('GUIDES-19: a file that is not a PNG, and an empty one', () => {
        expect(problemOf(Buffer.from('GIF89a......'))).toMatch(/not a PNG/);
        expect(problemOf(new Uint8Array(0))).toMatch(/not a PNG/);
    });

    it('GUIDES-19: a file past the size limit', () => {
        expect(problemOf(Buffer.concat([ok(), Buffer.alloc(ICON_MAX_FILE_BYTES)]))).toMatch(
            /too large/,
        );
    });

    it('GUIDES-19: an image past the side limit, one pixel past', () => {
        expect(problemOf(makePng({ width: ICON_MAX_SIDE + 1, height: 1 }))).toMatch(/larger/);
        expect(problemOf(makePng({ width: 1, height: ICON_MAX_SIDE + 1 }))).toMatch(/larger/);
        expect(problemOf(makePng({ width: ICON_MAX_SIDE, height: 1 }))).toBeNull();
    });

    it('GUIDES-19: an interlaced image, an empty one, a colour format PNG lacks', () => {
        expect(problemOf(makePng({ width: 2, height: 2, interlace: 1 }))).toMatch(/interlaced/);
        expect(problemOf(makePng({ width: 0, height: 2 }))).toMatch(/empty/);
        expect(problemOf(makePng({ width: 1, height: 1, colorType: 2, depth: 4 }))).toMatch(
            /colour format/,
        );
        expect(problemOf(makePng({ width: 1, height: 1, colorType: 5 }))).toMatch(/colour format/);
    });

    it('GUIDES-19: the inflate is held to exactly the size the header promises, whatever the image', () => {
        const caps: number[] = [];
        const recording: Inflate = (data, options) => {
            caps.push(options.maxOutputLength);
            return inflateSync(data, options);
        };
        /* RGBA 3x2: (3*4+1)*2; grey 1-bit 9x3: (2+1)*3; RGB 16-bit 2x2: (12+1)*2 */
        decodePng(makePng({ width: 3, height: 2 }), recording);
        decodePng(makePng({ width: 9, height: 3, colorType: 0, depth: 1 }), recording);
        decodePng(makePng({ width: 2, height: 2, colorType: 2, depth: 16 }), recording);
        expect(caps).toEqual([26, 9, 26]);
    });

    it('GUIDES-19: a decompression bomb is refused, and what stops it is that cap', () => {
        const header = Buffer.alloc(13);
        header.writeUInt32BE(2, 0);
        header.writeUInt32BE(2, 4);
        header[8] = 8;
        header[9] = 6;
        const bomb = Buffer.concat([
            SIGNATURE,
            chunk('IHDR', header),
            chunk('IDAT', deflateSync(Buffer.alloc(8 * 1024 * 1024))),
            chunk('IEND', new Uint8Array(0)),
        ]);
        expect(bomb.length).toBeLessThan(ICON_MAX_FILE_BYTES);
        expect(problemOf(bomb)).toMatch(/size its header says/);
        /* the same bytes through an inflate with no cap are far past the header's size: the
         * decoder's own check on the result, a second line, also refuses them */
        const uncapped: Inflate = data => inflateSync(data);
        const r = decodePng(bomb, uncapped);
        expect(r.ok).toBe(false);
    });

    it('GUIDES-19: image data too short or too long for the header', () => {
        expect(problemOf(makePng({ width: 2, height: 2, raw: Buffer.alloc(5) }))).toMatch(/size/);
        expect(problemOf(makePng({ width: 2, height: 2, raw: Buffer.alloc(50) }))).toMatch(/size/);
    });

    it('GUIDES-19: a row with a filter PNG does not have', () => {
        expect(
            problemOf(makePng({ width: 1, height: 1, raw: Buffer.from([9, 0, 0, 0, 0]) })),
        ).toMatch(/filter/);
    });

    it('GUIDES-19: a missing header, a cut chunk, a chunk past the file, no end', () => {
        expect(
            problemOf(
                Buffer.concat([
                    SIGNATURE,
                    chunk('IDAT', Buffer.alloc(0)),
                    chunk('IEND', Buffer.alloc(0)),
                ]),
            ),
        ).toMatch(/header/);
        expect(problemOf(ok().subarray(0, ok().length - 5))).toMatch(/cut short|longer|end/);
        const lying = Buffer.from(ok());
        lying.writeUInt32BE(0x7fffffff, 8);
        expect(problemOf(lying)).toMatch(/longer than the file/);
        expect(problemOf(ok().subarray(0, ok().length - 12))).toMatch(/end/);
    });

    it('GUIDES-19: a palette image with no palette, or a pixel past it', () => {
        expect(
            problemOf(makePng({ width: 1, height: 1, colorType: 3, raw: rawRows([[0]]) })),
        ).toMatch(/palette/);
        expect(
            problemOf(
                makePng({
                    width: 1,
                    height: 1,
                    colorType: 3,
                    palette: [1, 2, 3],
                    raw: rawRows([[5]]),
                }),
            ),
        ).toMatch(/missing colour/);
    });
});
