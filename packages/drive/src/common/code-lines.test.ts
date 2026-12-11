import { describe, expect, it } from 'vitest';
import type { Snapshot } from './find.js';
import { readTarget } from './codes-report.js';
import { parseDeviceList, type CodeDevice } from './code-lines.js';

/* a device of our own, so the line reading is tested apart from any console's types */
const DEVICE: CodeDevice = {
    ramTypes: new Map([
        [0x10, { kind: 'write', width: 1 }],
        [0x20, { kind: 'write', width: 2 }],
        [0x30, { kind: 'condition', width: 2, compare: '<' }],
    ]),
    skippedTypes: new Map([
        [0x40, 'a delay, not data'],
        [0x41, 'a copy, not a value'],
    ]),
    skipsNext: new Set([0x41]),
    writeTypes: '10/20',
};

describe('code lines read through a device', () => {
    it('files each line under its name by what the device says its type is', () => {
        const [cheat, other] = parseDeviceList(
            DEVICE,
            'Lives\n10000021 0009\n# a note\n\nTimer\n30000010 0005\n20000010 0120',
        );
        expect(cheat?.label).toBe('Lives');
        expect(cheat?.targets).toEqual([
            {
                kind: 'write',
                width: 1,
                line: '10000021 0009',
                address: 0x80000021,
                value: 9,
            },
        ]);
        expect(other?.targets.map(t => [t.kind, t.address, t.width, t.value])).toEqual([
            ['condition', 0x80000010, 2, 5],
            ['write', 0x80000010, 2, 0x120],
        ]);
    });

    it('skips what names no value, with the line a skipped type owns', () => {
        const [cheat] = parseDeviceList(
            DEVICE,
            'Copy\n40000000 0010\n41000100 0004\n20000200 0000',
        );
        expect(cheat?.targets).toEqual([]);
        expect(cheat?.skipped).toEqual([
            { line: '40000000 0010', why: 'a delay, not data' },
            { line: '41000100 0004', why: 'a copy, not a value' },
            { line: '20000200 0000', why: 'part of 41000100 0004' },
        ]);
        expect(() => parseDeviceList(DEVICE, 'Copy\n41000100 0004')).toThrow(
            /isn't followed by the code line it needs/,
        );
    });

    it('expands a repeater over a write of the device', () => {
        const [cheat] = parseDeviceList(DEVICE, 'All\n50000302 0001\n10000040 0007');
        expect(cheat?.targets.map(t => [t.address, t.value])).toEqual([
            [0x80000040, 7],
            [0x80000042, 8],
            [0x80000044, 9],
        ]);
        expect(() => parseDeviceList(DEVICE, 'All\n50000302 0001\n30000040 0007')).toThrow(
            /isn't followed by an 10\/20 write/,
        );
    });

    it('keeps an 8-bit value to its byte, and placeholders unfilled', () => {
        const [max, any] = parseDeviceList(DEVICE, 'Max\n10000021 01FF\nAny\n20000010 00??');
        expect(max?.targets[0]).toMatchObject({ value: 0xff, listed: 0x1ff });
        expect(any?.targets[0]?.value).toBeNull();
    });

    it("refuses a type the device doesn't know, a code typo and an odd 16-bit address", () => {
        expect(() => parseDeviceList(DEVICE, 'X\n99000010 0001')).toThrow(
            /code type 99 is not one this reads/,
        );
        expect(() => parseDeviceList(DEVICE, 'X\n8012345 0001')).toThrow(/isn't a code line/);
        expect(() => parseDeviceList(DEVICE, 'X\n20000011 0001')).toThrow(/odd address/);
    });
});

describe('readTarget', () => {
    it("reads a float lead in the snapshot's byte order", () => {
        const ram = Buffer.alloc(16);
        ram.writeFloatLE(1.5, 4);
        ram.writeFloatBE(-2.25, 8);
        const little: Snapshot = {
            frame: 1,
            ram,
            layout: { platform: 'psx', byteOrder: 'little' },
        };
        const big: Snapshot = { ...little, layout: { platform: 'n64', byteOrder: 'big' } };
        const lead = (address: number) =>
            ({ kind: 'lead', read: 'float', line: 'f', address, width: 4, value: null }) as const;
        expect(readTarget(lead(0x80000004), little)).toBe(1.5);
        expect(readTarget(lead(0x80000008), big)).toBe(-2.25);
        expect(readTarget(lead(0x80000004), big)).not.toBe(1.5);
    });
});
