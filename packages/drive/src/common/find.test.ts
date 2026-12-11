import { describe, expect, it } from 'vitest';
import {
    describeCandidate,
    findAddresses,
    parseSteps,
    parseValues,
    rankNamedFirst,
    type Snapshot,
    valueAt,
} from './find.js';

const RAM_BYTES = 64;

/* a RAM image with the given big-endian writes at offsets from 0x80000000 */
function ram(
    frame: number,
    writes: Array<[offset: number, width: 1 | 2 | 4, value: number]> = [],
): Snapshot {
    const buf = Buffer.alloc(RAM_BYTES);
    for (const [offset, width, value] of writes) {
        if (width === 1) buf.writeUInt8(value & 0xff, offset);
        else if (width === 2) buf.writeUInt16BE(value & 0xffff, offset);
        else buf.writeUInt32BE(value >>> 0, offset);
    }
    return { frame, ram: buf, layout: { platform: 'n64', byteOrder: 'big' } };
}

/* the same, as a little-endian console (the PlayStation) holds it */
function littleRam(
    frame: number,
    writes: Array<[offset: number, width: 2 | 4, value: number]>,
): Snapshot {
    const buf = Buffer.alloc(RAM_BYTES);
    for (const [offset, width, value] of writes) {
        if (width === 2) buf.writeUInt16LE(value & 0xffff, offset);
        else buf.writeUInt32LE(value >>> 0, offset);
    }
    return { frame, ram: buf, layout: { platform: 'psx', byteOrder: 'little' } };
}

describe('findAddresses: byte order', () => {
    it("reads a little-endian console's values in its own order", () => {
        const at = [
            littleRam(1, [[0x10, 4, 300]]),
            littleRam(2, [[0x10, 4, 700]]),
            littleRam(3, [[0x10, 4, 1200]]),
        ];
        const found = findAddresses(at, at, { kind: 'values', values: [300, 700, 1200] });
        expect(found[0]).toMatchObject({ address: 0x80000010, width: 4, values: [300, 700, 1200] });
        /* the low half of a little-endian word is at its own address, not 2 bytes on */
        expect(found[0]?.also).toContainEqual({ address: 0x80000010, width: 2 });
        const second = at[1];
        if (!second) throw new Error('no second snapshot');
        expect(valueAt(second, 0x80000010, 2, false)).toBe(700);
    });

    it('reads a signed 16-bit value little-endian', () => {
        const at = [littleRam(1, [[0x20, 2, -2]]), littleRam(2, [[0x20, 2, 5]])];
        const found = findAddresses(at, at, { kind: 'values', values: [-2, 5] });
        expect(found[0]).toMatchObject({ address: 0x80000020, width: 2, sign: 'signed' });
    });

    it('refuses snapshots of two byte orders in one search', () => {
        const at = [ram(1, [[0x10, 4, 1]]), littleRam(2, [[0x10, 4, 2]])];
        expect(() => findAddresses(at, at, { kind: 'values', values: [1, 2] })).toThrow(
            /differ in byte order/,
        );
    });
});

describe('findAddresses: values', () => {
    it('finds a 32-bit count by its sequence, with its low bytes folded in', () => {
        const at = [ram(1, [[0x10, 4, 10]]), ram(2, [[0x10, 4, 19]]), ram(3, [[0x10, 4, 30]])];
        const found = findAddresses(at, at, { kind: 'values', values: [10, 19, 30] });
        expect(found).toHaveLength(1);
        expect(found[0]).toMatchObject({
            address: 0x80000010,
            width: 4,
            sign: 'either',
            values: [10, 19, 30],
            changes: 2,
            also: [
                { address: 0x80000012, width: 2 },
                { address: 0x80000013, width: 1 },
            ],
        });
    });

    it('tells a signed byte from an unsigned one', () => {
        /* a constant neighbour, so no 16- or 32-bit reading holds the byte's values too */
        const at = [
            ram(1, [
                [0x04, 1, 7],
                [0x05, 1, 0xff],
            ]),
            ram(2, [
                [0x04, 1, 7],
                [0x05, 1, 0x02],
            ]),
        ];
        const signed = findAddresses(at, at, { kind: 'values', values: [-1, 2] });
        expect(signed.map(c => [c.address, c.width, c.sign])).toEqual([[0x80000005, 1, 'signed']]);
        const unsigned = findAddresses(at, at, { kind: 'values', values: [255, 2] });
        expect(unsigned.map(c => [c.address, c.sign, c.values])).toEqual([
            [0x80000005, 'unsigned', [255, 2]],
        ]);
    });

    it('reads 16-bit values big-endian and only at even addresses', () => {
        const at = [ram(1, [[0x21, 2, 0x0102]]), ram(2, [[0x21, 2, 0x0103]])];
        /* 0x0102 at 0x21 is misaligned: a MIPS lh can't load it, so it's no candidate */
        expect(findAddresses(at, at, { kind: 'values', values: [0x0102, 0x0103] })).toEqual([]);
        const aligned = [ram(1, [[0x22, 2, 0x0102]]), ram(2, [[0x22, 2, 0x0103]])];
        const found = findAddresses(aligned, aligned, {
            kind: 'values',
            values: [0x0102, 0x0103],
        });
        /* the word holding it reads the same values, so it leads and the 16-bit one folds in */
        expect(found.map(c => [c.address, c.width, c.also])).toEqual([
            [0x80000020, 4, [{ address: 0x80000022, width: 2 }]],
        ]);
    });

    it('skips "?" and ranks the value that changes least across the whole series first', () => {
        const series = [
            ram(1, [
                [0x00, 4, 5],
                [0x08, 4, 5],
            ]),
            ram(2, [
                [0x00, 4, 9],
                [0x08, 4, 7],
            ]),
            ram(3, [
                [0x00, 4, 7],
                [0x08, 4, 7],
            ]),
        ];
        const at = [series[0], series[2]].filter(s => s !== undefined);
        const found = findAddresses(at, series, { kind: 'values', values: [5, 7] });
        expect(found.map(c => [c.address, c.changes])).toEqual([
            [0x80000008, 1],
            [0x80000000, 2],
        ]);
        const any = findAddresses(series, series, { kind: 'values', values: [5, null, 7] });
        expect(any.map(c => c.address)).toEqual([0x80000008, 0x80000000]);
    });
});

describe('findAddresses: changes', () => {
    it('finds the values that change in exactly the given steps', () => {
        const a = ram(1);
        const b = ram(2, [
            [0x04, 1, 1],
            [0x08, 1, 1],
        ]);
        const c = ram(3, [
            [0x04, 1, 1],
            [0x08, 1, 2],
        ]);
        const found = findAddresses([a, b, c], [a, b, c], {
            kind: 'changes',
            steps: ['changed', 'same'],
        });
        /* 0x04 changes only in the first step; 0x08 changes in both */
        expect(found.map(c => [c.address, c.width])).toEqual([[0x80000004, 4]]);
        expect(found[0]?.also).toEqual([
            { address: 0x80000004, width: 2 },
            { address: 0x80000004, width: 1 },
        ]);
    });

    it('refuses a query that matches every quiet byte or miscounts the snapshots', () => {
        const at = [ram(1), ram(2)];
        expect(() => findAddresses(at, at, { kind: 'changes', steps: ['same'] })).toThrow(
            /at least one "changed"/,
        );
        expect(() => findAddresses(at, at, { kind: 'values', values: [1] })).toThrow(
            /1 values for 2 snapshots/,
        );
        expect(() =>
            findAddresses(at, at, { kind: 'changes', steps: ['changed', 'same'] }),
        ).toThrow(/2 steps for 2 snapshots/);
        expect(() => findAddresses(at, at, { kind: 'values', values: [null, null] })).toThrow(
            /every value/,
        );
    });
});

describe('ranking and parsing', () => {
    it('puts candidates the code names ahead of others that change as often, keeping order', () => {
        const both = [
            ram(1, [
                [0x00, 4, 1],
                [0x10, 4, 1],
            ]),
            ram(2, [
                [0x00, 4, 2],
                [0x10, 4, 2],
            ]),
        ];
        const found = findAddresses(both, both, { kind: 'values', values: [1, 2] });
        expect(found.map(c => c.address)).toEqual([0x80000000, 0x80000010]);
        const ranked = rankNamedFirst(found, c => c.address === 0x80000010);
        expect(ranked.map(c => c.address)).toEqual([0x80000010, 0x80000000]);
    });

    it('parses values and steps, refusing anything else', () => {
        expect(parseValues('10,?,-3')).toEqual([10, null, -3]);
        expect(() => parseValues('10,x')).toThrow(/"x" isn't a whole number/);
        expect(() => parseValues('10,,3')).toThrow(/"" isn't/);
        expect(parseSteps('changed,same,?')).toEqual(['changed', 'same', null]);
        expect(() => parseSteps('changed,moved')).toThrow(/"moved"/);
    });

    it('describes a candidate with its type, values and the narrower matches', () => {
        const line = describeCandidate(
            {
                address: 0x800f89d0,
                width: 4,
                sign: 'either',
                values: [10, 19, 30],
                changes: 3,
                also: [{ address: 0x800f89d3, width: 1 }],
            },
            1,
            22,
        );
        expect(line).toBe(
            '#1  0x800F89D0  u32/s32  10 → 19 → 30  (changes in 3 of 22 steps)  also u8/s8 0x800F89D3',
        );
    });
});
