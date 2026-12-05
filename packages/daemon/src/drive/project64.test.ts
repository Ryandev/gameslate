import { describe, expect, it } from 'vitest';
import { isProject64, parseProject64, romCrcPair } from './project64.js';

const FILE = [
    '[A4BF9306-BF0CDFD1-C:45]',
    'Name=Some Game (U) (V1.0)',
    '',
    '$Infinite Health',
    'Note=Turn it on in game.',
    '80385F83 0008',
    '',
    '$Level Modifier',
    '800F6E3F 00??',
    '00 Spiral Mountain',
    '0C (12:00 PM - Noon)',
    '',
    '$All Items',
    '50000304 0002',
    '81200000 0001',
    '',
    '$Coins',
    '81000010 ????',
    '03E7 Max',
].join('\r\n');

describe('parseProject64', () => {
    it("reads the ROM's CRC pair and name, each $ cheat, its codes and its options", () => {
        const list = parseProject64(FILE);
        expect(list.rom).toEqual({
            crc: 'A4BF9306-BF0CDFD1',
            country: 0x45,
            name: 'Some Game (U) (V1.0)',
        });
        expect(list.cheats.map(c => [c.label, c.targets.map(t => t.address)])).toEqual([
            ['Infinite Health', [0x80385f83]],
            ['Level Modifier', [0x800f6e3f]],
            ['All Items', [0x80200000, 0x80200004, 0x80200008]],
            ['Coins', [0x80000010]],
        ]);
        expect(list.cheats[3]?.options).toEqual([{ value: 0x3e7, label: 'Max' }]);
        expect(list.cheats[1]?.options).toEqual([
            { value: 0x00, label: 'Spiral Mountain' },
            { value: 0x0c, label: '(12:00 PM - Noon)' },
        ]);
    });

    it('tells a Project64 file from a GameShark list by its ROM header', () => {
        expect(isProject64(FILE)).toBe(true);
        expect(isProject64('[A4BF9306-BF0CDFD1-C:45]\nName=X')).toBe(true);
        expect(isProject64('Infinite Health\n80385F83 0008')).toBe(false);
        expect(isProject64('$999 Money\n81000010 03E7')).toBe(false);
    });

    it.each([
        ['no ROM header', '$X\n80385F83 0008', /names no ROM/],
        ['two ROMs', '[A4BF9306-BF0CDFD1-C:45]\n[CD7559AC-B26CF5AE-C:45]\n$X', /a second ROM/],
        [
            'a line it does not know',
            '[A4BF9306-BF0CDFD1-C:45]\n$X\nCheat0="X"',
            /isn't a Project64/,
        ],
        ['a code before any cheat', '[A4BF9306-BF0CDFD1-C:45]\n80385F83 0008', /before any cheat/],
        ['a mistyped code', '[A4BF9306-BF0CDFD1-C:45]\n$X\n8038F83 0008', /isn't a code line/],
        [
            'an option under a cheat without a placeholder (a cut-short code)',
            '[A4BF9306-BF0CDFD1-C:45]\n$X\n80385F83 0008\n8038 0008',
            /names a value, but X has no placeholder/,
        ],
        ['Name= before the header', 'Name=X\n[A4BF9306-BF0CDFD1-C:45]', /before the ROM header/],
    ])('refuses %s', (_, text, error) => {
        expect(() => parseProject64(text)).toThrow(error);
    });
});

describe('romCrcPair', () => {
    it('reads the header CRC words at 0x10, as Project64 writes them', () => {
        const rom = new Uint8Array(0x40);
        rom.set([0xa4, 0xbf, 0x93, 0x06, 0xbf, 0x0c, 0xdf, 0xd1], 0x10);
        expect(romCrcPair(rom)).toBe('A4BF9306-BF0CDFD1');
        expect(() => romCrcPair(new Uint8Array(0x10))).toThrow(/too short/);
    });
});
