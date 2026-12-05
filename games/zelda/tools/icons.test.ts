import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { iconFrom, resizeNearest } from './icons.js';

/*
 * The icon drawing against the Python renderer's. pillow-nearest.json was made by Pillow 13's
 * NEAREST resize of synthetic rows (each pixel's value is its column); on the real archives every
 * icon matched the Python's pixel for pixel (97 OoT, 81 MM).
 */

interface Case {
    from: number;
    to: number;
    sources: number[];
}
const { cases } = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../fixtures/pillow-nearest.json'), 'utf8'),
) as { cases: Case[] };

/* A version-0 RGBA32 OTEX texture whose red channel is its column. */
function texture(w: number, h: number): Uint8Array {
    const raw = new Uint8Array(80 + w * h * 4);
    const v = new DataView(raw.buffer);
    raw.set([0x58, 0x45, 0x54, 0x4f], 4);
    v.setUint32(64, 1, true);
    v.setUint32(68, w, true);
    v.setUint32(72, h, true);
    v.setUint32(76, w * h * 4, true);
    for (let i = 0; i < w * h; i++) raw.set([i % w, 0, 0, 255], 80 + i * 4);
    return raw;
}

describe('resizeNearest', () => {
    it.each(cases.map(c => [`${c.from} → ${c.to}`, c] as const))(
        'picks the pixels Pillow picks: %s',
        (_name, c) => {
            const row = Uint8Array.from({ length: c.from * 4 }, (_, i) =>
                i % 4 === 0 ? i / 4 : 0,
            );
            const out = resizeNearest({ width: c.from, height: 1, pixels: row }, c.to, 1);
            expect(Array.from({ length: c.to }, (_, x) => out.pixels[x * 4])).toEqual(c.sources);
        },
    );
});

describe('iconFrom', () => {
    it('scales a 32 px texture to 120 px, centred on a transparent 128 px square', () => {
        const icon = iconFrom(texture(32, 32));
        expect(icon).toMatchObject({ width: 128, height: 128 });
        const px = (x: number, y: number) =>
            Array.from(icon?.pixels.subarray((y * 128 + x) * 4, (y * 128 + x) * 4 + 4) ?? []);
        expect(px(3, 3)).toEqual([0, 0, 0, 0]);
        expect(px(4, 4)).toEqual([0, 0, 0, 255]);
        expect(px(123, 64)).toEqual([31, 0, 0, 255]);
        expect(px(124, 64)).toEqual([0, 0, 0, 0]);
    });

    it('keeps a 32×16 texture’s shape (120×60), and scales an HD one down to 128 px', () => {
        const wide = iconFrom(texture(32, 16));
        const alpha = (x: number, y: number) => wide?.pixels[(y * 128 + x) * 4 + 3];
        expect([alpha(64, 33), alpha(64, 34), alpha(64, 93), alpha(64, 94)]).toEqual([
            0, 255, 255, 0,
        ]);
        expect(iconFrom(texture(256, 256))).toMatchObject({ width: 128, height: 128 });
    });
});
