import { deflateSync } from 'node:zlib';

/* PNG files built by hand for the icon tests: any colour format, any filter, and the damaged
 * ones a stranger's file may be. The decoder's own encoder (sources' encodePng) only makes RGBA. */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
const crc = (bytes: Uint8Array): number => {
    let c = 0xffffffff;
    for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};

export const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function chunk(type: string, data: Uint8Array): Buffer {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    Buffer.from(data).copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
}

export interface PngSpec {
    width: number;
    height: number;
    depth?: number;
    colorType?: number;
    interlace?: number;
    /** the rows as PNG stores them, each starting with its filter byte; default: all zero */
    raw?: Uint8Array;
    palette?: number[];
    trns?: number[];
    /** extra chunks placed before the image data */
    extra?: Buffer[];
}

export function makePng(spec: PngSpec): Buffer {
    const depth = spec.depth ?? 8;
    const colorType = spec.colorType ?? 6;
    const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType] ?? 4;
    const rowBytes = Math.ceil((spec.width * channels * depth) / 8);
    const header = Buffer.alloc(13);
    header.writeUInt32BE(spec.width, 0);
    header.writeUInt32BE(spec.height, 4);
    header[8] = depth;
    header[9] = colorType;
    header[12] = spec.interlace ?? 0;
    const raw = spec.raw ?? Buffer.alloc((rowBytes + 1) * spec.height);
    return Buffer.concat([
        SIGNATURE,
        chunk('IHDR', header),
        ...(spec.palette ? [chunk('PLTE', Uint8Array.from(spec.palette))] : []),
        ...(spec.trns ? [chunk('tRNS', Uint8Array.from(spec.trns))] : []),
        ...(spec.extra ?? []),
        chunk('IDAT', deflateSync(raw)),
        chunk('IEND', new Uint8Array(0)),
    ]);
}

/** The raw rows (a filter byte, then the bytes) for `rows` of already-packed row bytes. */
export function rawRows(rows: number[][], filter = 0): Buffer {
    return Buffer.from(rows.flatMap(r => [filter, ...r]));
}

/** `rows` filtered with `filter` (1 sub, 2 up, 3 average, 4 paeth), as an encoder writes them. */
export function filteredRows(rows: number[][], filter: number, bpp: number): Buffer {
    const paeth = (a: number, b: number, c: number) => {
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        if (pa <= pb && pa <= pc) return a;
        return pb <= pc ? b : c;
    };
    const out: number[] = [];
    rows.forEach((row, y) => {
        out.push(filter);
        row.forEach((v, x) => {
            const left = x >= bpp ? (row[x - bpp] ?? 0) : 0;
            const up = y > 0 ? (rows[y - 1]?.[x] ?? 0) : 0;
            const upLeft = y > 0 && x >= bpp ? (rows[y - 1]?.[x - bpp] ?? 0) : 0;
            const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter] ?? 0;
            out.push((v - predictor) & 0xff);
        });
    });
    return Buffer.from(out);
}

/** An `.ico` holding `images` (each a whole file) at the sizes given. */
export function makeIco(images: { side: number; data: Buffer }[]): Buffer {
    const head = Buffer.alloc(6 + images.length * 16);
    head.writeUInt16LE(0, 0);
    head.writeUInt16LE(1, 2);
    head.writeUInt16LE(images.length, 4);
    let offset = head.length;
    images.forEach((img, i) => {
        const at = 6 + i * 16;
        head[at] = img.side >= 256 ? 0 : img.side;
        head[at + 1] = head[at];
        head.writeUInt16LE(1, at + 4);
        head.writeUInt16LE(32, at + 6);
        head.writeUInt32LE(img.data.length, at + 8);
        head.writeUInt32LE(offset, at + 12);
        offset += img.data.length;
    });
    return Buffer.concat([head, ...images.map(i => i.data)]);
}
