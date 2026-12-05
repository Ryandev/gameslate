import { describe, expect, it } from 'vitest';
import {
    pyFloat,
    pyFloatRepr,
    pyFormatFixed,
    pyHtmlEscape,
    pyJsonDumps,
    pyRound,
    pyStr,
} from './py.js';

/* Golden values printed by CPython 3 (repr, round(v,2), round(v,1), round(v), :.1f, :.2f). */
const GOLDEN: Array<[number, string, string, string, number, string, string]> = [
    [0.125, '0.125', '0.12', '0.1', 0, '0.1', '0.12'],
    [2.5, '2.5', '2.5', '2.5', 2, '2.5', '2.50'],
    [0.5, '0.5', '0.5', '0.5', 0, '0.5', '0.50'],
    [1.5, '1.5', '1.5', '1.5', 2, '1.5', '1.50'],
    [-0.5, '-0.5', '-0.5', '-0.5', 0, '-0.5', '-0.50'],
    [0.375, '0.375', '0.38', '0.4', 0, '0.4', '0.38'],
    [1 / 3, '0.3333333333333333', '0.33', '0.3', 0, '0.3', '0.33'],
    [123.456, '123.456', '123.46', '123.5', 123, '123.5', '123.46'],
    [1e-5, '1e-05', '0.0', '0.0', 0, '0.0', '0.00'],
    [1e16, '1e+16', '1e+16', '1e+16', 1e16, '10000000000000000.0', '10000000000000000.00'],
    [
        1e15,
        '1000000000000000.0',
        '1000000000000000.0',
        '1000000000000000.0',
        1e15,
        '1000000000000000.0',
        '1000000000000000.00',
    ],
    [5, '5.0', '5.0', '5.0', 5, '5.0', '5.00'],
    [-2.675, '-2.675', '-2.67', '-2.7', -3, '-2.7', '-2.67'],
    [0.1 + 0.2, '0.30000000000000004', '0.3', '0.3', 0, '0.3', '0.30'],
    [12345678.9, '12345678.9', '12345678.9', '12345678.9', 12345679, '12345678.9', '12345678.90'],
];

describe('Python-compatible number formatting', () => {
    it.each(GOLDEN)('%d', (...[v, repr, r2, r1, r0, f1, f2]) => {
        expect(pyFloatRepr(v)).toBe(repr);
        expect(pyStr(pyRound(v, 2))).toBe(r2);
        expect(pyStr(pyRound(v, 1))).toBe(r1);
        expect(pyRound(v)).toBe(r0);
        expect(pyFormatFixed(v, 1)).toBe(f1);
        expect(pyFormatFixed(v, 2)).toBe(f2);
    });

    it('refuses to print a non-integer plain number as an int', () => {
        expect(() => pyStr(0.5)).toThrow(/PyFloat/);
    });
});

describe('pyJsonDumps', () => {
    it('matches json.dumps(indent=2) with ensure_ascii', () => {
        const value = { a: [1, pyFloat(2), { b: 'é\n"x\u0001' }], e: [], f: {} };
        expect(pyJsonDumps(value)).toBe(
            '{\n  "a": [\n    1,\n    2.0,\n    {\n      "b": "\\u00e9\\n\\"x\\u0001"\n    }\n  ],\n  "e": [],\n  "f": {}\n}',
        );
    });

    it('matches json.dumps(indent=1, ensure_ascii=False)', () => {
        expect(pyJsonDumps({ a: 'é' }, { indent: 1, ensureAscii: false })).toBe('{\n "a": "é"\n}');
    });

    it('keeps Map insertion order for integer-like keys', () => {
        expect(
            pyJsonDumps(
                new Map([
                    ['10', 1],
                    ['2', 2],
                ]),
                { indent: 0 },
            ),
        ).toBe('{\n"10": 1,\n"2": 2\n}');
    });
});

describe('pyHtmlEscape', () => {
    it('escapes like html.escape(quote=True)', () => {
        expect(pyHtmlEscape(`<a href="x">Tom & Jerry's</a>`)).toBe(
            '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#x27;s&lt;/a&gt;',
        );
    });
});
