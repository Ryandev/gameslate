/* RGBA → PNG (8-bit RGBA, no interlace): the core encodes the images plugins return as pixels.
 * Node's zlib does the deflate. */
import { deflateSync } from 'node:zlib';
import { guard } from '@mabelguide/sdk';

export interface Rgba {
    width: number;
    height: number;
    pixels: Uint8Array;
}

const SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const COLOR_TYPE_RGBA = 6;
const BIT_DEPTH = 8;
const FILTER_NONE = 0;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
    let c = 0xffffffff;
    for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    Buffer.from(data).copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
}

export function encodePng(img: Rgba): Buffer {
    /* the size comes from a plugin: checked against the pixels before anything is allocated from it. A
     * plugin can't send these sizes today (the asset writer and the wire schema refuse them first):
     * this is a second line of defence. */
    guard(
        Number.isSafeInteger(img.width) && Number.isSafeInteger(img.height),
        () => `PNG size ${img.width}x${img.height} is not whole numbers`,
    );
    guard(
        img.width >= 1 && img.height >= 1 && img.width <= 0x7fffffff && img.height <= 0x7fffffff,
        () => `PNG size ${img.width}x${img.height} is out of range`,
    );
    guard(
        img.pixels.length === img.width * img.height * 4,
        () =>
            `PNG ${img.width}x${img.height} needs ${img.width * img.height * 4} bytes of pixels, got ${img.pixels.length}`,
    );
    const header = Buffer.alloc(13);
    header.writeUInt32BE(img.width, 0);
    header.writeUInt32BE(img.height, 4);
    header[8] = BIT_DEPTH;
    header[9] = COLOR_TYPE_RGBA;
    const stride = img.width * 4;
    const raw = Buffer.alloc((stride + 1) * img.height);
    for (let y = 0; y < img.height; y++) {
        raw[y * (stride + 1)] = FILTER_NONE;
        Buffer.from(img.pixels.buffer, img.pixels.byteOffset + y * stride, stride).copy(
            raw,
            y * (stride + 1) + 1,
        );
    }
    return Buffer.concat([
        SIGNATURE,
        chunk('IHDR', header),
        chunk('IDAT', deflateSync(raw, { level: 9 })),
        chunk('IEND', new Uint8Array(0)),
    ]);
}
