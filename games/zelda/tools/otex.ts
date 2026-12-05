/*
 * libultraship texture resources (OTEX, "XETO" magic) → RGBA8 pixels. All nine N64 texture types
 * plus v1's raw RGBA32 flag. Ported from tools/extract-zelda-local-assets.py `decode_otex`, value
 * for value (same rounding, same greyscale fallback when a palette is missing or short); the
 * Python version's optional downscale is left to the caller.
 */

export interface RgbaImage {
    width: number;
    height: number;
    /** width × height × 4 bytes, row-major */
    pixels: Uint8Array;
}

const MAGIC = 'XETO';
const HEADER_V0_BYTES = 80;
const HEADER_V1_BYTES = 92;
const FIELDS_AT = 64;
const MAX_SIDE = 8192;
const RAW_RGBA32_FLAG = 1;

/* LUS TextureType values */
const RGBA32 = 1;

/* Value v of `bits` bits scaled to 0..255, rounded the way the Python port does. */
const scale5 = (v: number) => Math.floor((v * 255 + 15) / 31);
const scale3 = (v: number) => Math.floor((v * 255 + 3) / 7);

type Texel = (i: number, out: Uint8Array, o: number) => void;

const grey = (out: Uint8Array, o: number, v: number, a = 255) => {
    out[o] = v;
    out[o + 1] = v;
    out[o + 2] = v;
    out[o + 3] = a;
};

const nibble = (buf: Uint8Array, i: number) => {
    const byte = buf[i >> 1] ?? 0;
    return i & 1 ? byte & 0x0f : byte >> 4;
};

/** A palette lookup for `need` entries, else greyscale (index × step) without a usable palette. */
function paletted(tlut: Uint8Array | null, need: 16 | 256, step: number) {
    const entries = tlut ? tlut.length / 4 : 0;
    return (index: number, out: Uint8Array, o: number) => {
        if (tlut && entries >= need) {
            out.set(tlut.subarray(index * 4, index * 4 + 4), o);
        } else if (tlut && entries > 0 && need === 256) {
            /* CI8 with a short palette clamps to its last entry */
            const e = Math.min(index, entries - 1);
            out.set(tlut.subarray(e * 4, e * 4 + 4), o);
        } else {
            grey(out, o, index * step);
        }
    };
}

type Reader = (
    buf: Uint8Array,
    n: number,
    tlut: Uint8Array | null,
) => [bytes: number, texel: Texel];

/* For each texture type: the bytes w × h texels take, and how to read texel i into out[o..o+4]. */
const READERS: Record<number, Reader> = {
    [RGBA32]: (buf, n) => [n * 4, (i, out, o) => out.set(buf.subarray(i * 4, i * 4 + 4), o)],
    /* RGBA16: 5-5-5-1, big-endian */
    2: (buf, n) => [
        n * 2,
        (i, out, o) => {
            const v = ((buf[i * 2] ?? 0) << 8) | (buf[i * 2 + 1] ?? 0);
            out[o] = scale5((v >> 11) & 0x1f);
            out[o + 1] = scale5((v >> 6) & 0x1f);
            out[o + 2] = scale5((v >> 1) & 0x1f);
            out[o + 3] = (v & 1) * 255;
        },
    ],
    /* CI4, CI8 */
    3: (buf, n, tlut) => {
        const look = paletted(tlut, 16, 17);
        return [(n + 1) >> 1, (i, out, o) => look(nibble(buf, i), out, o)];
    },
    4: (buf, n, tlut) => {
        const look = paletted(tlut, 256, 1);
        return [n, (i, out, o) => look(buf[i] ?? 0, out, o)];
    },
    /* I4, I8 */
    5: (buf, n) => [(n + 1) >> 1, (i, out, o) => grey(out, o, nibble(buf, i) * 17)],
    6: (buf, n) => [n, (i, out, o) => grey(out, o, buf[i] ?? 0)],
    /* IA4: 3-bit intensity, 1-bit alpha; IA8: 4 + 4; IA16: 8 + 8 */
    7: (buf, n) => [
        (n + 1) >> 1,
        (i, out, o) => {
            const v = nibble(buf, i);
            grey(out, o, scale3((v >> 1) & 0x07), (v & 1) * 255);
        },
    ],
    8: (buf, n) => [
        n,
        (i, out, o) => grey(out, o, ((buf[i] ?? 0) >> 4) * 17, ((buf[i] ?? 0) & 0x0f) * 17),
    ],
    9: (buf, n) => [n * 2, (i, out, o) => grey(out, o, buf[i * 2] ?? 0, buf[i * 2 + 1] ?? 0)],
};

/** The header fields, or null when this isn't an OTEX resource with sane dimensions. */
function readHeader(raw: Uint8Array) {
    if (raw.length < HEADER_V0_BYTES) return null;
    if (String.fromCharCode(...raw.subarray(4, 8)) !== MAGIC) return null;
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const v1 = view.getUint32(8, true) >= 1 && raw.length >= HEADER_V1_BYTES;
    const width = view.getUint32(FIELDS_AT + 4, true);
    const height = view.getUint32(FIELDS_AT + 8, true);
    if (width === 0 || height === 0 || width > MAX_SIDE || height > MAX_SIDE) return null;
    const rawRgba32 = v1 && (view.getUint32(FIELDS_AT + 12, true) & RAW_RGBA32_FLAG) !== 0;
    return {
        type: rawRgba32 ? RGBA32 : view.getUint32(FIELDS_AT, true),
        width,
        height,
        start: v1 ? HEADER_V1_BYTES : HEADER_V0_BYTES,
        dataSize: view.getUint32(v1 ? FIELDS_AT + 24 : FIELDS_AT + 12, true),
    };
}

/** A texture's width and height from its header (both versions keep them at 68 and 72), as the
 * Python reads a vanilla texture's size; null when it isn't an OTEX resource. */
export function readOtexSize(raw: Uint8Array): { width: number; height: number } | null {
    if (raw.length < 80 || String.fromCharCode(...raw.subarray(4, 8)) !== 'XETO') return null;
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    return { width: view.getUint32(68, true), height: view.getUint32(72, true) };
}

/**
 * Decodes an OTEX resource; null when it isn't one, is malformed, or uses an unknown type.
 * `tlut` is the palette (RGBA8 entries) for CI4 / CI8 textures.
 */
export function decodeOtex(raw: Uint8Array, tlut: Uint8Array | null = null): RgbaImage | null {
    const h = readHeader(raw);
    if (!h || h.start + h.dataSize > raw.length) return null;
    const buf = raw.subarray(h.start, h.start + h.dataSize);
    const n = h.width * h.height;
    const reader = READERS[h.type]?.(buf, n, tlut);
    if (!reader || buf.length < reader[0]) return null;
    /* RGBA32 (what HD packs use) is already the output layout: one copy, not a call per texel */
    if (h.type === RGBA32) return { width: h.width, height: h.height, pixels: buf.slice(0, n * 4) };
    const pixels = new Uint8Array(n * 4);
    const [, texel] = reader;
    for (let i = 0; i < n; i++) texel(i, pixels, i * 4);
    return { width: h.width, height: h.height, pixels };
}
