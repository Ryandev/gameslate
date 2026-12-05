import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lusCrc64 } from './lus-crc64.js';
import { decodeOtex } from './otex.js';

/*
 * The TypeScript ports against the Python renderer they replace. otex-vectors.json was made by
 * running tools/extract-zelda-local-assets.py `decode_otex` over synthetic textures (every type,
 * both header versions, with and without palettes; no game data), built from the same LCG as here.
 */

interface Vector {
    version: number;
    type: number;
    w: number;
    h: number;
    flags: number;
    seed: number;
    tlut: number | null;
    sha256: string | null;
}
const vectors = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../fixtures/otex-vectors.json'), 'utf8'),
) as Vector[];

function lcgBytes(seed: number, n: number): Uint8Array {
    const out = new Uint8Array(n);
    let s = seed >>> 0;
    for (let i = 0; i < n; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        out[i] = s >>> 24;
    }
    return out;
}

const DATA_BYTES: Record<number, (n: number) => number> = {
    1: n => n * 4,
    2: n => n * 2,
    3: n => (n + 1) >> 1,
    4: n => n,
    5: n => (n + 1) >> 1,
    6: n => n,
    7: n => (n + 1) >> 1,
    8: n => n,
    9: n => n * 2,
};

function otexBlob(c: Vector): Uint8Array {
    const n = c.w * c.h;
    const dataSize = c.flags & 1 ? n * 4 : (DATA_BYTES[c.type]?.(n) ?? 0);
    const header = c.version >= 1 ? 92 : 80;
    const raw = new Uint8Array(header + dataSize);
    const view = new DataView(raw.buffer);
    raw.set([0x58, 0x45, 0x54, 0x4f], 4);
    view.setUint32(8, c.version, true);
    view.setUint32(64, c.type, true);
    view.setUint32(68, c.w, true);
    view.setUint32(72, c.h, true);
    if (c.version >= 1) {
        view.setUint32(76, c.flags, true);
        view.setFloat32(80, 1, true);
        view.setFloat32(84, 1, true);
        view.setUint32(88, dataSize, true);
    } else {
        view.setUint32(76, dataSize, true);
    }
    raw.set(lcgBytes(c.seed, dataSize), header);
    return raw;
}

describe('decodeOtex matches the Python decoder', () => {
    it.each(
        vectors.map(c => [`v${c.version} type ${c.type} ${c.w}x${c.h} tlut ${c.tlut}`, c] as const),
    )('%s', (_name, c) => {
        const tlut = c.tlut === null ? null : lcgBytes(c.seed + 7, c.tlut * 4);
        const img = decodeOtex(otexBlob(c), tlut);
        expect(img && createHash('sha256').update(img.pixels).digest('hex')).toBe(c.sha256);
        expect(img?.width).toBe(c.w);
    });

    it('refuses what is not a texture, or is cut short', () => {
        const ok = otexBlob(vectors[0]!);
        expect(decodeOtex(ok.subarray(0, 79))).toBeNull();
        expect(decodeOtex(ok.subarray(0, ok.length - 1))).toBeNull();
        const notOtex = ok.slice();
        notOtex[4] = 0;
        expect(decodeOtex(notOtex)).toBeNull();
    });
});

describe('lusCrc64 matches the Python hash', () => {
    it.each([
        ['', 0xffffffffffffffffn],
        ['textures/icon_item_static/gItemIconBowTex', 0x4a520b81b6716c74n],
        ['__OTR__objects/gameplay_keep/gLinkAdultSkel', 0x4b36f3c7d53987b1n],
        ['é', 0xaf8485dacffbecb4n],
        /* three- and four-byte UTF-8 (encoded by hand: the sandbox has no TextEncoder) */
        ['mods/Zelda – Ünïcode/gTex', 3496387199740928201n],
        ['objects/𝄞/x', 18072026529200104638n],
    ])('%j', (path, expected) => {
        expect(lusCrc64(path)).toBe(expected);
    });
});
