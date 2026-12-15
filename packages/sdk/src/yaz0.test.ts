import { describe, expect, it } from 'vitest';
import { yaz0Decode } from './yaz0.js';

/* hand-made blocks: a header for `size` bytes, then the encoded groups */
const block = (size: number, body: number[]) => {
    const head = new Uint8Array(16);
    head.set([0x59, 0x61, 0x7a, 0x30]);
    new DataView(head.buffer).setUint32(4, size);
    return new Uint8Array([...head, ...body]);
};

describe('yaz0Decode', () => {
    it('copies literals', () => {
        expect([...yaz0Decode(block(3, [0b1110_0000, 1, 2, 3]))]).toEqual([1, 2, 3]);
    });

    it('repeats a back-reference, overlapping its own output', () => {
        /* "AB", then distance 2, length 4 (N=2): ABABAB */
        expect([...yaz0Decode(block(6, [0b1100_0000, 0x41, 0x42, 0x20, 0x01]))]).toEqual([
            0x41, 0x42, 0x41, 0x42, 0x41, 0x42,
        ]);
    });

    it('reads a long back-reference from its third byte (N=0: length + 0x12)', () => {
        /* one literal, then distance 1, length 0x12 + 2 = 20 */
        const out = yaz0Decode(block(21, [0b1000_0000, 7, 0x00, 0x00, 0x02]));
        expect(out).toHaveLength(21);
        expect(out.every(b => b === 7)).toBe(true);
    });

    it('reads a 12-bit distance and starts a second group after eight chunks', () => {
        /* eight literals 0..7, then a second group: distance 0x008 (R=7), length 3 (N=1) */
        const out = yaz0Decode(block(11, [0xff, 0, 1, 2, 3, 4, 5, 6, 7, 0b0000_0000, 0x10, 0x07]));
        expect([...out]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2]);
    });

    it("reads all four of the distance's high bits from the first byte (a distance past 0x7ff)", () => {
        /* 5, 6, then eight runs of 0x111 copying the 6 (distance 1), then distance 0x88a
         * (R=0x889, N=1), length 3: back to the first three bytes */
        const run = [0x00, 0x00, 0xff];
        const body = [0b1100_0000, 5, 6, ...[1, 2, 3, 4, 5, 6].flatMap(() => run)];
        body.push(0b0000_0000, ...run, ...run, 0x18, 0x89);
        const out = yaz0Decode(block(0x88d, body));
        expect([...out.subarray(0x88a)]).toEqual([5, 6, 6]);
    });

    it('accepts a last back-reference longer than the block, cut at its size', () => {
        /* distance 1, length 17 (N=15) asked for, but the block holds only 5 bytes */
        expect([...yaz0Decode(block(5, [0b1000_0000, 9, 0xf0, 0x00]))]).toEqual([9, 9, 9, 9, 9]);
    });

    it('reads a block that sits inside a larger buffer (a view with an offset)', () => {
        /* the bytes before it would read as a size of 0xaabb5961 from the buffer's start */
        const inside = new Uint8Array([0xaa, 0xbb, ...block(3, [0b1110_0000, 1, 2, 3])]).subarray(
            2,
        );
        expect([...yaz0Decode(inside)]).toEqual([1, 2, 3]);
    });

    it('refuses what is not a Yaz0 block, and one that runs short', () => {
        expect(() => yaz0Decode(new Uint8Array(16))).toThrow(/not a Yaz0 block/);
        expect(() => yaz0Decode(block(4, [0b1110_0000, 1, 2, 3]))).toThrow(/ends at 3 of 4/);
    });

    it('refuses a back-reference before the start of the output', () => {
        /* one literal, then distance 2 (R=1): only one byte to copy from */
        expect(() => yaz0Decode(block(4, [0b1000_0000, 1, 0x10, 0x01]))).toThrow(
            /reference before the start at 1/,
        );
    });

    it('refuses a header shorter than 16 bytes', () => {
        expect(() => yaz0Decode(new Uint8Array([0x59, 0x61, 0x7a, 0x30, 0, 0, 0, 0]))).toThrow(
            /shorter than its 16-byte header/,
        );
        expect(() => yaz0Decode(block(0, []).subarray(0, 15))).toThrow(
            /shorter than its 16-byte header/,
        );
    });

    it('refuses a size its bytes cannot hold, and no size they can', () => {
        /* 3 bytes after the header hold at most one 0x111-byte run: 0x111 passes the header and
         * fails on its first chunk, 0x112 fails at the header */
        expect(() => yaz0Decode(block(0x111, [0, 0x10, 0]))).toThrow(
            /reference before the start at 0/,
        );
        expect(() => yaz0Decode(block(0x112, [0, 0x10, 0]))).toThrow(
            /a Yaz0 block of 19 bytes says it holds 274/,
        );
        /* 4 bytes could start a second run: rounded up, two runs' worth passes the header */
        expect(() => yaz0Decode(block(0x222, [0, 0x10, 0, 0]))).toThrow(
            /reference before the start at 0/,
        );
        expect(() => yaz0Decode(block(0xffffffff, [0, 0, 0]))).toThrow(
            /a Yaz0 block of 19 bytes says it holds 4294967295/,
        );
    });
});
