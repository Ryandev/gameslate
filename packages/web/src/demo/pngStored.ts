/*
 * An RGBA PNG with no compression (zlib "stored" blocks): the page has no synchronous deflate, and
 * the writer wants its bytes at once. The files are bigger than the daemon's, and valid.
 */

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

function adler32(bytes: Uint8Array): number {
    let a = 1;
    let b = 0;
    for (const x of bytes) {
        a = (a + x) % 65521;
        b = (b + a) % 65521;
    }
    return ((b << 16) | a) >>> 0;
}

const MAX_STORED = 65535;
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function chunk(type: string, data: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
}

export function encodePngStored(img: {
    width: number;
    height: number;
    pixels: Uint8Array;
}): Uint8Array {
    const { width, height, pixels } = img;
    const stride = width * 4;
    const raw = new Uint8Array((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        raw.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
    }
    const blocks = Math.max(1, Math.ceil(raw.length / MAX_STORED));
    const z = new Uint8Array(2 + raw.length + blocks * 5 + 4);
    z[0] = 0x78;
    z[1] = 0x01;
    let at = 2;
    for (let i = 0; i < blocks; i++) {
        const part = raw.subarray(i * MAX_STORED, (i + 1) * MAX_STORED);
        z[at++] = i === blocks - 1 ? 1 : 0;
        z[at++] = part.length & 0xff;
        z[at++] = part.length >>> 8;
        z[at++] = ~part.length & 0xff;
        z[at++] = (~part.length >>> 8) & 0xff;
        z.set(part, at);
        at += part.length;
    }
    new DataView(z.buffer).setUint32(at, adler32(raw));
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    header.set([8, 6, 0, 0, 0], 8);
    const parts = [
        new Uint8Array(SIGNATURE),
        chunk('IHDR', header),
        chunk('IDAT', z),
        chunk('IEND', new Uint8Array(0)),
    ];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
        out.set(p, o);
        o += p.length;
    }
    return out;
}
