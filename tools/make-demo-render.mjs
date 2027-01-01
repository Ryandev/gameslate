#!/usr/bin/env node
/*
 * The demo's one Render picture (docs/specs/map.md, MAP-571): a 64 x 64 PNG of a made-up pattern
 * (a four-colour checkerboard with a diagonal stripe), drawn here from nothing: no game art, no
 * file read, nothing derived from a game (.claude/rules/data-licensing.md). It is checked in as
 * tools/fixtures/zelda-demo/2ship2harkinian/maps/woodfall_temple-demo-7.png, and
 * tests/demo-render-picture.test.ts fails if the file is not what this makes. Run
 * `node tools/make-demo-render.mjs` to write it again.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEMO_RENDER_FILE = path.join(
    ROOT,
    'tools/fixtures/zelda-demo/2ship2harkinian/maps/woodfall_temple-demo-7.png',
);
const SIZE = 64;
const CELL = 8;
const COLOURS = [
    [64, 96, 72],
    [112, 144, 96],
    [152, 120, 80],
    [88, 80, 104],
];
const STRIPE = [232, 216, 160];

const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
const crc32 = buf => {
    let c = 0xffffffff;
    for (const b of buf) c = (crcTable[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
};

/** An RGB PNG: `rows` is one Buffer a pixel row, each a filter byte (0) then width x 3 bytes. */
export function encodePng(width, height, rows) {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 2, 0, 0, 0], 8);
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header),
        chunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 9 })),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

/** The picture's PNG bytes, the same every time. */
export function demoRenderPng() {
    const rows = [];
    for (let y = 0; y < SIZE; y++) {
        const row = Buffer.alloc(1 + SIZE * 3);
        for (let x = 0; x < SIZE; x++) {
            const cell = (Math.floor(x / CELL) % 2) + 2 * (Math.floor(y / CELL) % 2);
            const onStripe = Math.abs(x - y) < 3;
            const [r, g, b] = onStripe ? STRIPE : (COLOURS[cell] ?? STRIPE);
            row.set([r, g, b], 1 + x * 3);
        }
        rows.push(row);
    }
    return encodePng(SIZE, SIZE, rows);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    fs.writeFileSync(DEMO_RENDER_FILE, demoRenderPng());
