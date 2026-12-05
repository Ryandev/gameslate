import { describe, expect, it } from 'vitest';
import {
    pyCapitalize,
    pyIntBase0,
    pyIsUpper,
    pyRstrip,
    PyValueError,
    pySplit,
    pySplitLines,
    pyStrip,
    pyStripChars,
} from './py-text.js';

/* Expected values are what CPython 3 returns for the same calls. */
describe('pyIntBase0', () => {
    it.each<[string, number]>([
        ['0', 0],
        ['00', 0],
        ['0_0', 0],
        ['42', 42],
        ['-7', -7],
        ['+7', 7],
        ['0x1F', 31],
        ['0X_ff', 255],
        ['-0x10', -16],
        ['0o17', 15],
        ['0b101', 5],
        ['1_000', 1000],
        [' 12 ', 12],
        ['-0', 0],
    ])('int(%j, 0) = %d', (s, expected) => {
        expect(pyIntBase0(s)).toBe(expected);
    });

    it.each(['08', '1__0', '_1', '1_', '0x', '', 'abc', '1.5', '0x1g'])('int(%j, 0) raises', s => {
        expect(() => pyIntBase0(s)).toThrow(PyValueError);
    });
});

describe('Python str methods', () => {
    it('splits and strips on Python whitespace, not JavaScript whitespace', () => {
        expect(pySplit(' a\x1cb\x85c﻿d ')).toEqual(['a', 'b', 'c﻿d']);
        expect(pyStrip('\x1f a \x85')).toBe('a');
        expect(pyStrip('﻿a')).toBe('﻿a');
        expect(pyStripChars('""a"b""', '"')).toBe('a"b');
    });

    it.each<[string, boolean]>([
        ['ABC', true],
        ['A_1', true],
        ['Abc', false],
        ['123', false],
        ['', false],
    ])('%j.isupper() = %s', (s, expected) => {
        expect(pyIsUpper(s)).toBe(expected);
    });

    it('capitalizes like str.capitalize', () => {
        expect(pyCapitalize('hELLO')).toBe('Hello');
        expect(pyCapitalize('')).toBe('');
    });
});

describe('line and trailing-space handling', () => {
    it('splits lines like str.splitlines', () => {
        expect(pySplitLines('a\x1cb\r\nc\x85d\n')).toEqual(['a', 'b', 'c', 'd']);
        expect(pySplitLines('a\n\nb')).toEqual(['a', '', 'b']);
        expect(pySplitLines('')).toEqual([]);
    });

    it('rstrips Python whitespace only', () => {
        expect(pyRstrip(' x \x1f\x85')).toBe(' x');
        expect(pyRstrip('x﻿')).toBe('x﻿');
    });
});
