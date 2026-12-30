/**
 * Dependency-free (only the sdk's guard) ISO/IEC 18004 QR Code matrix generator (Byte mode, ECC Level L, Versions 1–8).
 * Used to render offline "Pair Another Screen" SVG QR codes right inside Settings without
 * making any external network requests or violating strict CSP.
 */

import { guard, guardNotNull } from '@mabelguide/sdk';

/* The element at an index the algorithm keeps in range: a miss is a bug, not a zero. */
function byteAt(bytes: Uint8Array, index: number): number {
    const value = bytes[index];
    guardNotNull(value, () => `QR table read past its end at ${index}`);
    return value;
}

// Byte-mode data codewords capacity at ECC Level L for QR Versions 1..8
const VERSION_CAPACITIES_L = [
    0,
    19, // v1 (21x21)
    34, // v2 (25x25)
    55, // v3 (29x29)
    80, // v4 (33x33)
    108, // v5 (37x37)
    136, // v6 (41x41)
    156, // v7 (45x45)
    194, // v8 (49x49)
];

// ECC codewords per block (single block for v1..v5, 2 blocks for v6..v8 at Level L)
const VERSION_BLOCKS_L: Array<{ numBlocks: number; dataPerBlock: number; eccPerBlock: number }> = [
    { numBlocks: 0, dataPerBlock: 0, eccPerBlock: 0 },
    { numBlocks: 1, dataPerBlock: 19, eccPerBlock: 7 },
    { numBlocks: 1, dataPerBlock: 34, eccPerBlock: 10 },
    { numBlocks: 1, dataPerBlock: 55, eccPerBlock: 15 },
    { numBlocks: 1, dataPerBlock: 80, eccPerBlock: 20 },
    { numBlocks: 1, dataPerBlock: 108, eccPerBlock: 26 },
    { numBlocks: 2, dataPerBlock: 68, eccPerBlock: 18 },
    { numBlocks: 2, dataPerBlock: 78, eccPerBlock: 20 },
    { numBlocks: 2, dataPerBlock: 97, eccPerBlock: 24 },
];

const ALIGNMENT_POSITIONS: number[][] = [
    [],
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
        GF_EXP[i] = x;
        GF_LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = byteAt(GF_EXP, i - 255);
})();

function gfMul(a: number, b: number): number {
    if (a === 0 || b === 0) return 0;
    return byteAt(GF_EXP, byteAt(GF_LOG, a) + byteAt(GF_LOG, b));
}

function rsGeneratorPoly(degree: number): Uint8Array {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < degree; i++) {
        const next = new Uint8Array(poly.length + 1);
        const root = byteAt(GF_EXP, i);
        for (let j = 0; j < poly.length; j++) {
            const coefficient = byteAt(poly, j);
            next[j] = byteAt(next, j) ^ coefficient;
            next[j + 1] = byteAt(next, j + 1) ^ gfMul(coefficient, root);
        }
        poly = next;
    }
    return poly;
}

function rsRemainder(data: Uint8Array, eccLen: number): Uint8Array {
    const gen = rsGeneratorPoly(eccLen);
    const rem = new Uint8Array(eccLen);
    for (let i = 0; i < data.length; i++) {
        const factor = byteAt(data, i) ^ byteAt(rem, 0);
        rem.copyWithin(0, 1);
        rem[eccLen - 1] = 0;
        if (factor !== 0) {
            for (let j = 0; j < eccLen; j++) {
                rem[j] = byteAt(rem, j) ^ gfMul(byteAt(gen, j + 1), factor);
            }
        }
    }
    return rem;
}

const MAX_VERSION = 8;
/* Byte-mode header: 4-bit mode + 8-bit length (v1..v8), and the 4-bit terminator: 2 bytes. */
const HEADER_BYTES = 2;
/* Format info for ECC level L (01) + mask 0 (000), BCH-encoded (ISO/IEC 18004 §7.9). */
const FORMAT_DATA = 0b01000;
/* Top-left format copy, bits 14 down to 0: x=0..5,7,8 at y=8, then x=8 at y=7,5..0. */
const FORMAT_TOP_LEFT: ReadonlyArray<readonly [number, number]> = [
    [0, 8],
    [1, 8],
    [2, 8],
    [3, 8],
    [4, 8],
    [5, 8],
    [7, 8],
    [8, 8],
    [8, 7],
    [8, 5],
    [8, 4],
    [8, 3],
    [8, 2],
    [8, 1],
    [8, 0],
];

/** The smallest version (1..8) whose level-L capacity holds the payload. */
function chooseVersion(byteCount: number): number {
    for (let version = 1; version <= MAX_VERSION; version++) {
        if (byteCount + HEADER_BYTES <= (VERSION_CAPACITIES_L[version] ?? 0)) return version;
    }
    throw new Error(`QR payload too long (${byteCount} bytes)`);
}

/** Mode + length + payload + terminator, padded to whole bytes, then 0xEC/0x11 pad codewords. */
function dataCodewords(bytes: Uint8Array, totalDataBytes: number): Uint8Array {
    const bits: number[] = [];
    const pushBits = (val: number, len: number) => {
        for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    pushBits(0b0100, 4); // byte mode
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);
    pushBits(0, Math.min(4, totalDataBytes * 8 - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);
    const words = new Uint8Array(totalDataBytes);
    for (let i = 0; i < bits.length / 8; i++) {
        let v = 0;
        for (let b = 0; b < 8; b++) v = (v << 1) | (bits[i * 8 + b] ?? 0);
        words[i] = v;
    }
    const pads = [0xec, 0x11];
    for (let i = bits.length / 8, p = 0; i < totalDataBytes; i++, p ^= 1) words[i] = pads[p] ?? 0;
    return words;
}

/** Data and ECC codewords, block-interleaved as the symbol stores them. */
function interleavedCodewords(words: Uint8Array, version: number): number[] {
    const cfg = VERSION_BLOCKS_L[version];
    guard(cfg, `no block layout for QR version ${version}`);
    const blocks = Array.from({ length: cfg.numBlocks }, (_, b) =>
        words.slice(b * cfg.dataPerBlock, (b + 1) * cfg.dataPerBlock),
    );
    const ecc = blocks.map(block => rsRemainder(block, cfg.eccPerBlock));
    const out: number[] = [];
    for (let i = 0; i < cfg.dataPerBlock; i++) for (const block of blocks) out.push(block[i] ?? 0);
    for (let i = 0; i < cfg.eccPerBlock; i++) for (const block of ecc) out.push(block[i] ?? 0);
    return out;
}

/** The module grid: function patterns first (marked so data skips them), then data, then format. */
class QrGrid {
    readonly modules: boolean[][];
    private readonly isFunc: boolean[][];

    constructor(
        readonly size: number,
        private readonly version: number,
    ) {
        const grid = () => Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
        this.modules = grid();
        this.isFunc = grid();
    }

    private func(x: number, y: number): boolean {
        return this.isFunc[y]?.[x] ?? false;
    }

    private set(x: number, y: number, dark: boolean): void {
        const row = this.modules[y];
        if (row) row[x] = dark;
    }

    private setFunc(x: number, y: number, dark: boolean): void {
        if (x < 0 || x >= this.size || y < 0 || y >= this.size) return;
        this.set(x, y, dark);
        const row = this.isFunc[y];
        if (row) row[x] = true;
    }

    /** Finders with separators, timing lines, alignment patterns, reserved format area, version. */
    drawFunctionPatterns(): void {
        const { size } = this;
        for (const [cx, cy] of [
            [3, 3],
            [size - 4, 3],
            [3, size - 4],
        ] as const) {
            for (let dy = -4; dy <= 4; dy++) {
                for (let dx = -4; dx <= 4; dx++) {
                    const dist = Math.max(Math.abs(dx), Math.abs(dy));
                    this.setFunc(cx + dx, cy + dy, dist !== 2 && dist !== 4);
                }
            }
        }
        for (let i = 0; i < size; i++) {
            if (!this.func(i, 6)) this.setFunc(i, 6, i % 2 === 0);
            if (!this.func(6, i)) this.setFunc(6, i, i % 2 === 0);
        }
        this.drawAlignment();
        this.reserveFormatArea();
        if (this.version >= 7) this.drawVersionInfo();
    }

    private drawAlignment(): void {
        const aligns = ALIGNMENT_POSITIONS[this.version] ?? [];
        const corner = this.size - 7;
        for (const ay of aligns) {
            for (const ax of aligns) {
                /* these three overlap the finder patterns */
                if (
                    (ax === 6 && ay === 6) ||
                    (ax === 6 && ay === corner) ||
                    (ax === corner && ay === 6)
                ) {
                    continue;
                }
                for (let dy = -2; dy <= 2; dy++) {
                    for (let dx = -2; dx <= 2; dx++) {
                        this.setFunc(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
                    }
                }
            }
        }
    }

    private reserveFormatArea(): void {
        const { size } = this;
        for (let i = 0; i <= 8; i++) {
            if (i === 6) continue;
            if (!this.func(i, 8)) this.setFunc(i, 8, false);
            if (!this.func(8, i)) this.setFunc(8, i, false);
        }
        for (let i = 0; i < 8; i++) {
            if (!this.func(size - 1 - i, 8)) this.setFunc(size - 1 - i, 8, false);
            if (!this.func(8, size - 1 - i)) this.setFunc(8, size - 1 - i, false);
        }
        this.setFunc(8, size - 8, true); // the dark module
    }

    private drawVersionInfo(): void {
        let rem = this.version;
        for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
        const bits = (this.version << 12) | rem;
        for (let i = 0; i < 18; i++) {
            const dark = ((bits >>> i) & 1) === 1;
            const a = this.size - 11 + (i % 3);
            const b = Math.floor(i / 3);
            this.setFunc(a, b, dark);
            this.setFunc(b, a, dark);
        }
    }

    /** Codeword bits in upward/downward two-column zig-zags, masked with pattern 0. */
    placeData(codewords: readonly number[]): void {
        const bits = codewords.flatMap(cw => [7, 6, 5, 4, 3, 2, 1, 0].map(b => (cw >>> b) & 1));
        let bitIdx = 0;
        let upward = true;
        for (let right = this.size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5; // skip the vertical timing column
            for (let vert = 0; vert < this.size; vert++) {
                const y = upward ? this.size - 1 - vert : vert;
                for (const x of [right, right - 1]) {
                    if (this.func(x, y)) continue;
                    const bit = bitIdx < bits.length ? bits[bitIdx++] === 1 : false;
                    this.set(x, y, (x + y) % 2 === 0 ? !bit : bit); // mask 0: (x + y) % 2 === 0
                }
            }
            upward = !upward;
        }
    }

    writeFormatInfo(): void {
        let rem = FORMAT_DATA;
        for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
        const format = ((FORMAT_DATA << 10) | rem) ^ 0x5412;
        const bit = (b: number) => ((format >>> b) & 1) === 1;
        FORMAT_TOP_LEFT.forEach(([x, y], idx) => this.set(x, y, bit(14 - idx)));
        /* second copy: bits 14..8 up the bottom-left column, bits 7..0 along the top-right row */
        for (let idx = 0; idx < 7; idx++) this.set(8, this.size - 1 - idx, bit(14 - idx));
        for (let idx = 0; idx < 8; idx++) this.set(this.size - 8 + idx, 8, bit(7 - idx));
    }
}

export function encodeQrMatrix(text: string): boolean[][] {
    const bytes = new TextEncoder().encode(text);
    const version = chooseVersion(bytes.length);
    const words = dataCodewords(bytes, VERSION_CAPACITIES_L[version] ?? 0);
    const grid = new QrGrid(17 + version * 4, version);
    grid.drawFunctionPatterns();
    grid.placeData(interleavedCodewords(words, version));
    grid.writeFormatInfo();
    return grid.modules;
}
