import { describe, expect, it } from 'vitest';
import { Bytes } from './bytes.js';

/* Bytes must read exactly as Buffer does: decoders move from one to the other unchanged. */
const NUMBER_READS = [
    ['readUInt8', 1],
    ['readInt8', 1],
    ['readUInt16LE', 2],
    ['readUInt16BE', 2],
    ['readInt16LE', 2],
    ['readInt16BE', 2],
    ['readUInt32LE', 4],
    ['readUInt32BE', 4],
    ['readInt32LE', 4],
    ['readInt32BE', 4],
    ['readFloatLE', 4],
    ['readFloatBE', 4],
    ['readDoubleLE', 8],
    ['readBigUInt64LE', 8],
    ['readBigUInt64BE', 8],
    ['readBigInt64LE', 8],
] as const;

let seed = 5;
const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;

function outcome(f: () => unknown): unknown {
    try {
        const v = f();
        return Number.isNaN(v) ? 'NaN' : v;
    } catch (e) {
        return e instanceof RangeError ? 'RangeError' : `other: ${String(e)}`;
    }
}

/* Thousands of random comparisons against Buffer: about a second idle, over vitest's 5 s on a
 * loaded machine (2026-12-13). Room for load, not a budget (testing.md, "Time under load"). */
const RANDOM_COMPARISON_TIMEOUT_MS = 30_000;

describe('Bytes', () => {
    it(
        'reads every number type exactly as Buffer does, including past the end',
        () => {
            for (let i = 0; i < 4000; i++) {
                const buf = Buffer.from(Array.from({ length: rnd(24) }, () => rnd(256)));
                const start = rnd(4);
                const sub = buf.subarray(start);
                const bytes = new Bytes(new Uint8Array(buf)).subarray(start);
                for (const [method, size] of NUMBER_READS) {
                    const offset = rnd(sub.length + 2);
                    expect(
                        outcome(() => bytes[method](offset)),
                        `${method}@${offset}`,
                    ).toEqual(outcome(() => sub[method](offset)));
                    if (offset + size <= sub.length) {
                        expect(bytes[method](offset)).toEqual(sub[method](offset));
                    }
                }
            }
        },
        RANDOM_COMPARISON_TIMEOUT_MS,
    );

    it(
        'matches Buffer for subarray, indexOf and latin1/ascii text',
        () => {
            for (let i = 0; i < 2000; i++) {
                const buf = Buffer.from(Array.from({ length: rnd(20) }, () => rnd(256)));
                const bytes = new Bytes(new Uint8Array(buf));
                const a = rnd(buf.length + 3) - 1;
                const b = rnd(buf.length + 3) - 1;
                expect([...bytes.subarray(a, b).data]).toEqual([...buf.subarray(a, b)]);
                const needle = rnd(256);
                const from = rnd(buf.length + 1);
                expect(bytes.indexOf(needle, from)).toBe(buf.indexOf(needle, from));
                const s = rnd(buf.length + 1);
                const e = rnd(buf.length + 2);
                for (const enc of ['latin1', 'ascii'] as const) {
                    expect(bytes.toString(enc, s, e)).toBe(buf.toString(enc, s, e));
                }
            }
        },
        RANDOM_COMPARISON_TIMEOUT_MS,
    );

    it('shares memory with the array it views', () => {
        const data = new Uint8Array([1, 2, 3, 4]);
        const bytes = new Bytes(data).subarray(1);
        data[2] = 9;
        expect(bytes.readUInt8(1)).toBe(9);
        expect(Bytes.fromArrayBuffer(new Uint8Array([7, 0]).buffer).readUInt16LE()).toBe(7);
    });
});
