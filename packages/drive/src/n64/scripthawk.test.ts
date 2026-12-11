import { describe, expect, it } from 'vitest';
import {
    flagCheats,
    hawkCheats,
    isHawkFlags,
    isScriptHawk,
    parseHawkFlags,
    parseScriptHawk,
    typeOf,
    versionIndex,
} from './scripthawk.js';

/* the shape of a ScriptHawk module (games/*.lua), written here rather than copied */
const MODULE = `local Game = {
\tMemory = { -- Version order: USA N64, Europe N64
\t\tlives = {0x0010, 0x0014}, -- Byte
\t\tmap = {0x0020, nil}, -- u16_be
\t\t-- a note between entries
\t\tx_position = {0x0030, 0x0034}, -- Float
\t\tactor_list = {0x0040, 0x0044},
\t},
\tspeedy_speeds = { .001, .01 },
};
function Game.detectVersion(romName, romHash) end
return Game;`;

describe('ScriptHawk modules', () => {
    it('reads the Memory table: releases from its comment, an address per release, nil where one lacks it', () => {
        expect(isScriptHawk(MODULE)).toBe(true);
        expect(isScriptHawk('Infinite Health\n81000010 0008')).toBe(false);
        expect(parseScriptHawk(MODULE)).toEqual({
            versions: ['USA N64', 'Europe N64'],
            entries: [
                { name: 'lives', addresses: [0x10, 0x14], note: 'Byte' },
                { name: 'map', addresses: [0x20, null], note: 'u16_be' },
                { name: 'x_position', addresses: [0x30, 0x34], note: 'Float' },
                { name: 'actor_list', addresses: [0x40, 0x44], note: '' },
            ],
        });
    });

    it.each([
        ['-- 1 USA, 2 Europe, 3 Japan', ['USA', 'Europe', 'Japan']],
        ['', ['1', '2', '3']],
    ])('names the releases from "%s"', (comment, versions) => {
        const text = `Memory = { ${comment}\n a = {0x1, 0x2, 0x3},\n}`;
        expect(parseScriptHawk(text).versions).toEqual(versions);
    });

    it('reads an entry on the opening line as an entry, its comment as its type', () => {
        expect(
            parseScriptHawk('Memory = { a = {0x10, 0x14}, -- u16_be\n b = {0x20, 0x24},\n}'),
        ).toEqual({
            versions: ['1', '2'],
            entries: [
                { name: 'a', addresses: [0x10, 0x14], note: 'u16_be' },
                { name: 'b', addresses: [0x20, 0x24], note: '' },
            ],
        });
    });

    it('skips an entry with fewer addresses than the release given needs', () => {
        const [, b] = hawkCheats(
            parseScriptHawk('Memory = { -- 1 USA, 2 Europe\n a = {0x10, 0x14},\n b = {0x20},\n}'),
            '2',
        );
        expect(b?.skipped).toEqual([{ line: 'b', why: 'no address for Europe' }]);
    });

    it.each([
        ['Byte', { width: 1, read: 'int', signed: false }],
        ['u8', { width: 1, read: 'int', signed: false }],
        ['s8', { width: 1, read: 'int', signed: true }],
        ['u16_be', { width: 2, read: 'int', signed: false }],
        ['s16', { width: 2, read: 'int', signed: true }],
        ['s16_be', { width: 2, read: 'int', signed: true }],
        ['short', { width: 2, read: 'int', signed: false }],
        ['u32_be', { width: 4, read: 'int', signed: false }],
        ['u32', { width: 4, read: 'int', signed: false }],
        ['s32', { width: 4, read: 'int', signed: true }],
        ['Word', { width: 4, read: 'int', signed: false }],
        ['int', { width: 4, read: 'int', signed: true }],
        ['Pointer', { width: 4, read: 'int', signed: false }],
        ['Float, ordered X, Z, Y in memory', { width: 4, read: 'float' }],
        ['See Game.modes for values', undefined],
        /* little-endian: N64 RAM is big-endian, so the note isn't a type this reads */
        ['s16_le', undefined],
        ['', undefined],
    ])('reads the type of "%s"', (note, type) => {
        expect(typeOf(note)).toEqual(type);
    });

    it('picks a release by number or name, and refuses one it lacks', () => {
        const module = parseScriptHawk(MODULE);
        expect(versionIndex(module, '2')).toBe(1);
        expect(versionIndex(module, 'europe n64')).toBe(1);
        expect(() => versionIndex(module, '3')).toThrow(
            'releases are 1 USA N64, 2 Europe N64: --version 3 is none of them',
        );
    });

    it('takes a release named like a number by its name', () => {
        const module = parseScriptHawk(
            'Memory = { -- Version order: 1.1, 1.0\n a = {0x10, 0x20},\n}',
        );
        expect(versionIndex(module, '1.0')).toBe(1);
        expect(versionIndex(module, '1')).toBe(0);
    });

    it('makes a RAM lead of each entry the release has, and says why it skips the rest', () => {
        const [lives, map, x, actors] = hawkCheats(parseScriptHawk(MODULE), 'Europe N64');
        expect(lives?.targets).toEqual([
            {
                kind: 'lead',
                read: 'int',
                signed: false,
                untyped: false,
                line: 'lives (Byte)',
                address: 0x80000014,
                width: 1,
                value: null,
            },
        ]);
        expect(map?.targets).toEqual([]);
        expect(map?.skipped).toEqual([{ line: 'map (u16_be)', why: 'no address for Europe N64' }]);
        expect(x?.targets[0]).toMatchObject({ address: 0x80000034, width: 4, read: 'float' });
        expect(actors?.targets[0]).toMatchObject({
            address: 0x80000044,
            width: 4,
            read: 'int',
            untyped: true,
        });
    });

    it('takes an address already in KSEG0 as it is', () => {
        const [entry] = hawkCheats(parseScriptHawk('Memory = {\n a = {0x80001000},\n}'), '1');
        expect(entry?.targets[0]?.address).toBe(0x80001000);
    });

    it.each([
        [
            'an entry it cannot read',
            'Memory = {\n a = 0x10,\n}',
            /"a = 0x10," isn't a ScriptHawk Memory entry/,
        ],
        [
            'an address that is not a number',
            'Memory = {\n a = {base + 4},\n}',
            /base \+ 4 isn't an address/,
        ],
        ['a table that never closes', 'Memory = {\n a = {0x10},\n', /never closes/],
        ['an empty table', 'Memory = {\n}', /names no address/],
        [
            'a comment naming fewer releases than the entries give',
            'Memory = { -- USA only\n a = {0x1, 0x2},\n}',
            /names 1 releases \(USA only\) but its entries give up to 2 addresses/,
        ],
        ['no table', 'local Game = {}', /no ScriptHawk Memory table/],
    ])('refuses %s', (_, text, message) => {
        expect(() => parseScriptHawk(text)).toThrow(message);
    });
});

const FLAGS = `return {
\t{byte=0x00, bit=0, name="Japes: Switch", type="Physical", map=7},
\t{byte=0x00, bit=6, name="Kong Unlocked: \\"Diddy\\"", type="Kong", nomap=true},
\t-- 0x01 > 0
\t{byte=0x01, bit=7, name="Untyped"},
};`;

describe('ScriptHawk flag lists', () => {
    it('reads each flag: its byte, bit, name and type', () => {
        expect(isHawkFlags(FLAGS)).toBe(true);
        expect(isHawkFlags(MODULE)).toBe(false);
        expect(parseHawkFlags(FLAGS)).toEqual([
            { byte: 0, bit: 0, name: 'Japes: Switch', type: 'Physical' },
            { byte: 0, bit: 6, name: 'Kong Unlocked: "Diddy"', type: 'Kong' },
            { byte: 1, bit: 7, name: 'Untyped', type: '' },
        ]);
    });

    it('makes a lead of each flag at the block given', () => {
        const [, kong, untyped] = flagCheats(parseHawkFlags(FLAGS), 0x80001000);
        expect(kong).toMatchObject({
            label: 'Kong: Kong Unlocked: "Diddy"',
            targets: [
                {
                    kind: 'lead',
                    read: 'flag',
                    line: '+0x0 bit 6',
                    address: 0x80001000,
                    width: 1,
                    bit: 6,
                },
            ],
        });
        expect(untyped?.label).toBe('Untyped');
        expect(untyped?.targets[0]?.address).toBe(0x80001001);
    });

    it.each([
        ['a flag with no bit', 'return {\n{byte=0x00, name="A"},\n}', /has no bit/],
        ['a bit past the byte', 'return {\n{byte=0x00, bit=8, name="A"},\n}', /bit 8 isn't 0 to 7/],
        ['a flag with no name', 'return {\n{byte=0x00, bit=1},\n}', /has no name/],
        [
            'a byte that is not a number',
            'return {\n{byte="x", bit=1, name="A"},\n}',
            /byte NaN isn't an offset/,
        ],
        [
            'two flags on one line',
            'return {\n{byte=0x00, bit=1, name="A"}, {byte=0x01, bit=2, name="B"},\n}',
            /isn't a ScriptHawk flag/,
        ],
        [
            'a flag outside braces',
            'return {\n{byte=0x00, bit=1, name="A"},\nbyte=0x02, bit=3, name="B",\n}',
            /"byte=0x02, bit=3, name="B"," isn't a ScriptHawk flag/,
        ],
        [
            'a flag split across lines',
            'return {\n{byte=0x00,\n bit=1, byte=0x02, name="A"},\n}',
            /isn't a ScriptHawk flag/,
        ],
        [
            'a line it cannot read',
            'return {\n{byte=0x00, bit=1, name="A"} junk\n}',
            /isn't a ScriptHawk flag/,
        ],
    ])('refuses %s', (_, text, message) => {
        expect(() => parseHawkFlags(text)).toThrow(message);
    });
});
