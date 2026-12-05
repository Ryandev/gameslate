/*
 * libultraship's resource-path hash: ECMA-182 CRC64, MSB first, initial value all ones, no final
 * xor (matches 2s2h.elf `_Z5CRC64PKc`; ported from tools/extract-zelda-local-assets.py).
 * Display lists name the textures and vertex arrays they load by this hash of their path.
 */

/* The table as two 32-bit halves: BigInt arithmetic is slow in the sandbox's interpreter, and an
 * archive's index hashes every path (35,646 in oot.o2r). */
const POLY_HI = 0x42f0e1eb;
const POLY_LO = 0xa9ea3693;
const TABLE_HI = new Uint32Array(256);
const TABLE_LO = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
    let hi = (i << 24) >>> 0;
    let lo = 0;
    for (let k = 0; k < 8; k++) {
        const top = hi & 0x80000000;
        hi = ((hi << 1) | (lo >>> 31)) >>> 0;
        lo = (lo << 1) >>> 0;
        if (top) {
            hi = (hi ^ POLY_HI) >>> 0;
            lo = (lo ^ POLY_LO) >>> 0;
        }
    }
    TABLE_HI[i] = hi;
    TABLE_LO[i] = lo;
}

/* A string's UTF-8 bytes (the sandbox has no TextEncoder). */
function utf8(text: string): number[] {
    const out: number[] = [];
    for (const ch of text) {
        const cp = ch.codePointAt(0) ?? 0;
        if (cp < 0x80) out.push(cp);
        else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
        else if (cp < 0x10000)
            out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        else
            out.push(
                0xf0 | (cp >> 18),
                0x80 | ((cp >> 12) & 0x3f),
                0x80 | ((cp >> 6) & 0x3f),
                0x80 | (cp & 0x3f),
            );
    }
    return out;
}

/** The hash as its two 32-bit halves, high first. */
export function lusCrc64Halves(path: string): [number, number] {
    let hi = 0xffffffff;
    let lo = 0xffffffff;
    for (const b of utf8(path)) {
        const index = ((hi >>> 24) ^ b) & 0xff;
        hi = (((hi << 8) | (lo >>> 24)) ^ (TABLE_HI[index] ?? 0)) >>> 0;
        lo = ((lo << 8) ^ (TABLE_LO[index] ?? 0)) >>> 0;
    }
    return [hi, lo];
}

export function lusCrc64(path: string): bigint {
    const [hi, lo] = lusCrc64Halves(path);
    return (BigInt(hi) << 32n) | BigInt(lo);
}
