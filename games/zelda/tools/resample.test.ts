import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BILINEAR, LANCZOS, resample } from './resample.js';

/*
 * The resampler against Pillow's. pillow-resample.json was made by Pillow 11.2 (the PC renderer's) Image.resize of
 * seeded random RGBA images (transparent, opaque and partly transparent pixels), up and down,
 * one axis or both: the sha256 of each result.
 */

interface Case {
    seed: number;
    w: number;
    h: number;
    nw: number;
    nh: number;
    filter: 'bilinear' | 'lanczos';
    sha256: string;
}
const cases = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../fixtures/pillow-resample.json'), 'utf8'),
) as Case[];

/* the generator the fixture was made with (numerical recipes' LCG, top byte) */
function image(c: Case): Uint8Array {
    const px = new Uint8Array(c.w * c.h * 4);
    let x = c.seed >>> 0;
    for (let i = 0; i < px.length; i++) {
        x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
        px[i] = x >>> 24;
    }
    for (let p = 3; p < px.length; p += 4) {
        const a = px[p] ?? 0;
        px[p] = a < 40 ? 0 : a > 200 ? 255 : a;
    }
    return px;
}

describe('resample', () => {
    it.each(cases.map(c => [`${c.filter} ${c.w}×${c.h} → ${c.nw}×${c.nh}`, c] as const))(
        'matches Pillow: %s',
        (_name, c) => {
            const out = resample(
                { width: c.w, height: c.h, pixels: image(c) },
                c.nw,
                c.nh,
                c.filter === 'bilinear' ? BILINEAR : LANCZOS,
            );
            expect(createHash('sha256').update(out.pixels).digest('hex')).toBe(c.sha256);
        },
    );
});
