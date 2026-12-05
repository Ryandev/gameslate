import { describe, expect, it } from 'vitest';
import { parseCheats } from './gameshark.js';

describe('parseCheats', () => {
    it.each([
        { line: '80123457 0063', kind: 'write', width: 1, address: 0x80123457, value: 0x63 },
        { line: '81123456 03E7', kind: 'write', width: 2, address: 0x80123456, value: 999 },
        { line: 'A0123457 0001', kind: 'write', width: 1, address: 0x80123457, value: 1 },
        { line: 'A1123456 0002', kind: 'write', width: 2, address: 0x80123456, value: 2 },
        { line: '88123457 0005', kind: 'button-write', width: 1, address: 0x80123457, value: 5 },
        { line: '89123456 0006', kind: 'button-write', width: 2, address: 0x80123456, value: 6 },
        {
            line: 'D0123457 0010',
            kind: 'condition',
            width: 1,
            address: 0x80123457,
            value: 0x10,
            compare: '==',
        },
        {
            line: 'D1123456 0020',
            kind: 'condition',
            width: 2,
            address: 0x80123456,
            value: 0x20,
            compare: '==',
        },
        {
            line: 'D2123457 0030',
            kind: 'condition',
            width: 1,
            address: 0x80123457,
            value: 0x30,
            compare: '!=',
        },
        {
            line: 'D3123456 0040',
            kind: 'condition',
            width: 2,
            address: 0x80123456,
            value: 0x40,
            compare: '!=',
        },
    ])('reads $line', target => {
        const [cheat] = parseCheats(`Name\n${target.line}`);
        expect(cheat?.targets).toEqual([target]);
    });

    it('files code lines under the name line before them, ignoring blanks and comments', () => {
        const cheats = parseCheats(
            '# from a list\nInfinite Health\n81100000 0008\n\nMax Coins\n80100003 0064\r\n81100004 0001\n',
        );
        expect(cheats.map(c => [c.label, c.targets.map(t => t.address)])).toEqual([
            ['Infinite Health', [0x80100000]],
            ['Max Coins', [0x80100003, 0x80100004]],
        ]);
    });

    it('files code lines before any name under "(unnamed)", and takes lowercase hex and a colon', () => {
        const [cheat] = parseCheats('8010000a:00ff');
        expect(cheat?.label).toBe('(unnamed)');
        expect(cheat?.targets[0]).toMatchObject({ address: 0x8010000a, value: 0xff });
    });

    it('expands a 50 repeater over the write after it', () => {
        const [cheat] = parseCheats('All Items\n50000304 0002\n81200000 0001');
        expect(cheat?.targets.map(t => [t.address, t.value, t.line])).toEqual([
            [0x80200000, 1, '81200000 0001'],
            [0x80200004, 3, '81200000 0001'],
            [0x80200008, 5, '81200000 0001'],
        ]);
    });

    it('keeps a byte repeater to a byte, as the device writes it', () => {
        const [cheat] = parseCheats('X\n50000201 0010\n80200000 00F0');
        expect(cheat?.targets.map(t => [t.address, t.value])).toEqual([
            [0x80200000, 0xf0],
            [0x80200001, 0x00],
        ]);
    });

    it('refuses a repeater that repeats 0 times, or a placeholder', () => {
        expect(() => parseCheats('X\n50000004 0001\n81200000 0001')).toThrow(/repeats 0 times/);
        expect(() => parseCheats('X\n50000304 0002\n81200000 00??')).toThrow(/placeholder/);
    });

    it('reads a placeholder value (00??, XXXX) as a target with an unknown value', () => {
        const [cheat] = parseCheats('Level Modifier\n800F6E3F 00??\nD1000010 XXXX');
        expect(cheat?.targets.map(t => [t.address, t.width, t.value])).toEqual([
            [0x800f6e3f, 1, null],
            [0x80000010, 2, null],
        ]);
    });

    it('refuses a repeater not followed by a write', () => {
        expect(() => parseCheats('X\n50000304 0002\nNext Cheat')).toThrow(/isn't followed/);
        expect(() => parseCheats('X\n50000304 0002\nD0200000 0001')).toThrow(
            /isn't followed by an 80\/81 write/,
        );
        expect(() => parseCheats('X\n50000304 0002')).toThrow(/isn't followed/);
    });

    it('lists enablers and boot patches as skipped, with why', () => {
        const [cheat] = parseCheats(
            '(M)\nDE000400 0000\nF1000318 2400\nEE000000 0000\nFF000000 0000\nCC000000 0000\nF0000318 0024',
        );
        expect(cheat?.targets).toEqual([]);
        expect(cheat?.skipped.map(s => s.line.slice(0, 2))).toEqual([
            'DE',
            'F1',
            'EE',
            'FF',
            'CC',
            'F0',
        ]);
        expect(cheat?.skipped[1]?.why).toMatch(/code patch/);
    });

    it('refuses a type it does not know, rather than guess what it names', () => {
        expect(() => parseCheats('X\n2A123456 0001')).toThrow(/code type 2A is not one this reads/);
    });

    it('reads a byte code carrying more than a byte as the byte the device writes, noting the rest', () => {
        /* real lists do this (Doom 64 1.1's 8006338F FFFF): the field may be wider than the code */
        expect(parseCheats('X\n80123456 0100')[0]?.targets[0]).toMatchObject({
            value: 0,
            listed: 0x100,
        });
        expect(parseCheats('X\n80123456 00FF')[0]?.targets[0]).not.toHaveProperty('listed');
    });

    it('refuses a 16-bit code at an odd address', () => {
        expect(() => parseCheats('X\n81123457 0001')).toThrow(/16-bit code at an odd address/);
    });

    it('refuses a mistyped code line rather than read it as a name', () => {
        expect(() => parseCheats('Moon Jump\n8012345 0001\n81100000 0001')).toThrow(
            /"8012345 0001" isn't a code line/,
        );
        expect(() => parseCheats('X\n81123456-0001')).toThrow(/isn't a code line/);
        expect(() => parseCheats('X\n8033B21E 0008 ; infinite')).toThrow(/isn't a code line/);
        for (const name of ['Have All Stars', 'Add', 'Dead Face', '99', 'Cafe 1'])
            expect(parseCheats(`${name}\n81100000 0001`)[0]?.label).toBe(name);
    });
});
