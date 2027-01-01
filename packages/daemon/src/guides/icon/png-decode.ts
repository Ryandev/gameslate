import { inflateSync } from 'node:zlib';
import type { Rgba } from '@mabelguide/sources';

/*
 * A PNG read into pixels, for a guide site's icon (#29, GUIDES-19). The bytes are a stranger's:
 * every length is checked before it is used, the inflated size is held to what the header says,
 * and anything this doesn't read exactly is refused with a reason rather than guessed at. Only
 * the pixels leave here; the site's file is never served on (the image is encoded afresh).
 */

export const ICON_MAX_FILE_BYTES = 256 * 1024;
export const ICON_MAX_SIDE = 512;

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS: Record<number, readonly number[]> = {
    0: [1, 2, 4, 8, 16],
    2: [8, 16],
    3: [1, 2, 4, 8],
    4: [8, 16],
    6: [8, 16],
};

/** zlib's inflate, as far as the decoder uses it: a test stands in a recording one to prove what
 * cap the decoder gives it. */
export type Inflate = (data: Uint8Array, options: { maxOutputLength: number }) => Uint8Array;

export type DecodeResult = { ok: true; image: Rgba } | { ok: false; problem: string };

export const isPng = (bytes: Uint8Array): boolean =>
    bytes.length >= 8 && SIGNATURE.every((b, i) => bytes[i] === b);

const fail = (problem: string): DecodeResult => ({ ok: false, problem });

interface Header {
    width: number;
    height: number;
    depth: number;
    colorType: number;
}

function readChunks(bytes: Uint8Array): { type: string; data: Uint8Array }[] | string {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const chunks: { type: string; data: Uint8Array }[] = [];
    let at = 8;
    while (at < bytes.length) {
        if (at + 12 > bytes.length) return 'a chunk is cut short';
        const length = view.getUint32(at);
        const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
        if (at + 12 + length > bytes.length) return `the ${type} chunk is longer than the file`;
        chunks.push({ type, data: bytes.subarray(at + 8, at + 8 + length) });
        at += 12 + length;
        if (type === 'IEND') return chunks;
    }
    return 'there is no end to the image';
}

function readHeader(chunks: { type: string; data: Uint8Array }[]): Header | string {
    const first = chunks[0];
    if (first?.type !== 'IHDR' || first.data.length !== 13) return 'the header is missing';
    const view = new DataView(first.data.buffer, first.data.byteOffset, 13);
    const header = {
        width: view.getUint32(0),
        height: view.getUint32(4),
        depth: first.data[8] ?? 0,
        colorType: first.data[9] ?? -1,
    };
    if (first.data[12] !== 0) return 'an interlaced image is not read';
    if (first.data[10] !== 0 || first.data[11] !== 0) return 'the compression is not PNG’s';
    if (!DEPTHS[header.colorType]?.includes(header.depth))
        return 'the colour format is not one PNG has';
    if (header.width === 0 || header.height === 0) return 'the image is empty';
    if (header.width > ICON_MAX_SIDE || header.height > ICON_MAX_SIDE)
        return `the image is larger than ${ICON_MAX_SIDE} pixels a side`;
    return header;
}

function unfilter(raw: Uint8Array, h: Header, rowBytes: number, bpp: number): Uint8Array | string {
    const out = new Uint8Array(rowBytes * h.height);
    for (let y = 0; y < h.height; y++) {
        const filter = raw[y * (rowBytes + 1)] ?? 0;
        if (filter > 4) return 'a row has a filter PNG does not';
        for (let x = 0; x < rowBytes; x++) {
            const cur = raw[y * (rowBytes + 1) + 1 + x] ?? 0;
            const left = x >= bpp ? (out[y * rowBytes + x - bpp] ?? 0) : 0;
            const up = y > 0 ? (out[(y - 1) * rowBytes + x] ?? 0) : 0;
            const upLeft = y > 0 && x >= bpp ? (out[(y - 1) * rowBytes + x - bpp] ?? 0) : 0;
            const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter] ?? 0;
            out[y * rowBytes + x] = (cur + predictor) & 0xff;
        }
    }
    return out;
}

function paeth(a: number, b: number, c: number): number {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    return pb <= pc ? b : c;
}

/** A sample `index` of a row at `depth` bits, as 0..255 (16 bits keep their high byte). */
function sampleOf(row: Uint8Array, index: number, depth: number): number {
    if (depth === 8) return row[index] ?? 0;
    if (depth === 16) return row[index * 2] ?? 0;
    const perByte = 8 / depth;
    const byte = row[Math.floor(index / perByte)] ?? 0;
    const shift = 8 - depth * ((index % perByte) + 1);
    return (byte >> shift) & ((1 << depth) - 1);
}

/** A sample as the file holds it, all 16 bits of one included: what a colour key is compared to. */
function fullSampleOf(row: Uint8Array, index: number, depth: number): number {
    if (depth !== 16) return sampleOf(row, index, depth);
    return ((row[index * 2] ?? 0) << 8) | (row[index * 2 + 1] ?? 0);
}

/* the bytes of a `tRNS` colour key: one 16-bit value for grey, three for RGB, 0 for no key */
function colourKeyBytes(colorType: number): number {
    if (colorType === 0) return 2;
    return colorType === 2 ? 6 : 0;
}

/** The colour a grey or RGB image draws clear (its `tRNS`): one value per channel, as 16 bits. */
function colourKeyOf(h: Header, chunk: Uint8Array | undefined): number[] | null {
    if (!chunk) return null;
    const want = colourKeyBytes(h.colorType);
    if (want === 0 || chunk.length !== want) return null;
    return Array.from(
        { length: want / 2 },
        (_, i) => ((chunk[i * 2] ?? 0) << 8) | (chunk[i * 2 + 1] ?? 0),
    );
}

/** One pixel as [r, g, b, a], from its samples (`s(i)`: sample i of the pixel). */
function pixelOf(
    h: Header,
    s: (i: number) => number,
    palette: Uint8Array | undefined,
    alphas: Uint8Array | undefined,
): number[] | null {
    const grey = h.depth < 8 ? 255 / ((1 << h.depth) - 1) : 1;
    switch (h.colorType) {
        case 0:
            return [s(0) * grey, s(0) * grey, s(0) * grey, 255].map(Math.round);
        case 2:
            return [s(0), s(1), s(2), 255];
        case 3: {
            const at = s(0) * 3;
            if (!palette || at + 2 >= palette.length) return null;
            return [
                palette[at] ?? 0,
                palette[at + 1] ?? 0,
                palette[at + 2] ?? 0,
                alphas?.[s(0)] ?? 255,
            ];
        }
        case 4:
            return [s(0), s(0), s(0), s(1)];
        default:
            return [s(0), s(1), s(2), s(3)];
    }
}

/** The unfiltered rows as RGBA, or why they can't be. */
function toPixels(
    rows: Uint8Array,
    h: Header,
    rowBytes: number,
    chunks: { type: string; data: Uint8Array }[],
): Uint8Array | string {
    const palette = chunks.find(c => c.type === 'PLTE')?.data;
    if (h.colorType === 3 && (!palette || palette.length % 3 !== 0))
        return 'the palette is missing';
    const alphas = chunks.find(c => c.type === 'tRNS')?.data;
    const key = colourKeyOf(h, alphas);
    const channels = CHANNELS[h.colorType] ?? 1;
    const pixels = new Uint8Array(h.width * h.height * 4);
    for (let y = 0; y < h.height; y++) {
        const row = rows.subarray(y * rowBytes, (y + 1) * rowBytes);
        for (let x = 0; x < h.width; x++) {
            const px = pixelOf(h, i => sampleOf(row, x * channels + i, h.depth), palette, alphas);
            if (px === null) return 'a pixel names a missing colour';
            /* a grey or RGB pixel of exactly the key colour is clear */
            if (key?.every((k, i) => fullSampleOf(row, x * channels + i, h.depth) === k)) px[3] = 0;
            pixels.set(px, (y * h.width + x) * 4);
        }
    }
    return pixels;
}

export function decodePng(bytes: Uint8Array, inflate: Inflate = inflateSync): DecodeResult {
    if (bytes.length > ICON_MAX_FILE_BYTES) return fail('the file is too large');
    if (!isPng(bytes)) return fail('it is not a PNG');
    const chunks = readChunks(bytes);
    if (typeof chunks === 'string') return fail(chunks);
    const h = readHeader(chunks);
    if (typeof h === 'string') return fail(h);
    const bitsPerPixel = (CHANNELS[h.colorType] ?? 1) * h.depth;
    const rowBytes = Math.ceil((h.width * bitsPerPixel) / 8);
    const expected = (rowBytes + 1) * h.height;
    const idat = Buffer.concat(chunks.filter(c => c.type === 'IDAT').map(c => c.data));
    let raw: Uint8Array;
    try {
        /* the cap is the size the header promises: a bomb is refused, not inflated */
        raw = inflate(idat, { maxOutputLength: expected });
    } catch {
        /* Recovered: an inflate that overruns or fails means the image is not what its header
         * says, so the decode is refused */
        return fail('the image data is not the size its header says');
    }
    if (raw.length !== expected) return fail('the image data is not the size its header says');
    const rows = unfilter(raw, h, rowBytes, Math.max(1, bitsPerPixel >> 3));
    if (typeof rows === 'string') return fail(rows);
    const pixels = toPixels(rows, h, rowBytes, chunks);
    if (typeof pixels === 'string') return fail(pixels);
    return { ok: true, image: { width: h.width, height: h.height, pixels } };
}
