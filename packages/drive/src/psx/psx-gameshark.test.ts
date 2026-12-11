import { describe, expect, it } from 'vitest';
import { parsePsxCheats } from './psx-gameshark.js';

/* hand-made lines in the device's format (no published list copied) */
describe('parsePsxCheats', () => {
    it.each([
        ['30012345 00FF', { kind: 'write', width: 1, address: 0x80012345, value: 0xff }],
        ['80012346 03E7', { kind: 'write', width: 2, address: 0x80012346, value: 999 }],
        ['10012346 0001', { kind: 'step', by: 'add', width: 2, value: 1 }],
        ['11012346 0001', { kind: 'step', by: 'subtract', width: 2 }],
        ['20012345 0001', { kind: 'step', by: 'add', width: 1 }],
        ['21012345 0001', { kind: 'step', by: 'subtract', width: 1 }],
        ['D0012346 0010', { kind: 'condition', compare: '==', width: 2 }],
        ['D1012346 0010', { kind: 'condition', compare: '!=', width: 2 }],
        ['D2012346 0010', { kind: 'condition', compare: '<', width: 2 }],
        ['D3012346 0010', { kind: 'condition', compare: '>', width: 2 }],
        ['E0012345 0010', { kind: 'condition', compare: '==', width: 1 }],
        ['E1012345 0010', { kind: 'condition', compare: '!=', width: 1 }],
        ['E2012345 0010', { kind: 'condition', compare: '<', width: 1 }],
        ['E3012345 0010', { kind: 'condition', compare: '>', width: 1 }],
        ['C0012346 1234', { kind: 'condition', compare: '==', width: 2 }],
    ])('reads %s', (line, target) => {
        const [cheat] = parsePsxCheats(`Max HP\n${line}`);
        expect(cheat?.label).toBe('Max HP');
        expect(cheat?.targets[0]).toMatchObject({ line, ...target });
    });

    it('expands a repeater over its 30/80 write', () => {
        const [cheat] = parsePsxCheats('All items\n50000402 0001\n80010000 0063');
        expect(cheat?.targets.map(t => [t.address, t.value])).toEqual([
            [0x80010000, 0x63],
            [0x80010002, 0x64],
            [0x80010004, 0x65],
            [0x80010006, 0x66],
        ]);
        expect(() => parsePsxCheats('x\n50000402 0001\nD0010000 0063')).toThrow(
            /isn't followed by an 30\/80 write/,
        );
    });

    it('skips what names no value, a copy with the line naming its destination', () => {
        const [cheat] = parsePsxCheats('Copy\nC2012340 0010\n80012350 0000\nC1000000 0100');
        expect(cheat?.targets).toEqual([]);
        expect(cheat?.skipped.map(s => s.line)).toEqual([
            'C2012340 0010',
            '80012350 0000',
            'C1000000 0100',
        ]);
        expect(cheat?.skipped[1]?.why).toBe('part of C2012340 0010');
        expect(() => parsePsxCheats('Copy\nC2012340 0010')).toThrow(/isn't followed by/);
        const [joker] = parsePsxCheats('Joker\nD4000000 FFFE');
        expect(joker?.skipped[0]?.why).toMatch(/button combination/);
    });

    it("refuses a type it doesn't know, and an odd 16-bit address", () => {
        expect(() => parsePsxCheats('x\n1F800000 0001')).toThrow(/code type 1F is not one/);
        expect(() => parsePsxCheats('x\n80012345 0001')).toThrow(/16-bit code at an odd address/);
    });
});
