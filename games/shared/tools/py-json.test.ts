import { describe, expect, it } from 'vitest';
import { PyFloat, pyJsonDumps } from './py.js';
import { parsePyJson, pyJsonLoads } from './py-json.js';

describe('parsePyJson', () => {
    it('keeps the int/float distinction json.load makes', () => {
        const v = parsePyJson('[1, 1.0, -0.5, 2e3, 0]');
        expect(v).toEqual([1, new PyFloat(1), new PyFloat(-0.5), new PyFloat(2000), 0]);
        expect(pyJsonDumps(v, { indent: 0 }).replace(/\n/g, '')).toBe('[1,1.0,-0.5,2000.0,0]');
    });

    it('round-trips strings, literals and key order', () => {
        const text = '{"b": "\\u00e9\\n", "a": [true, false, null], "c": {}}';
        expect(pyJsonDumps(parsePyJson(text), { indent: 1 })).toBe(
            '{\n "b": "\\u00e9\\n",\n "a": [\n  true,\n  false,\n  null\n ],\n "c": {}\n}',
        );
    });

    it('refuses objects whose key order JavaScript would rewrite', () => {
        expect(() => parsePyJson('{"10": 1, "2": 2}')).toThrow(/out of JS order/);
        expect(() => parsePyJson('{"a": 1, "2": 2}')).toThrow(/out of JS order/);
        expect(parsePyJson('{"10": 1, "2": 2}', 'lookup')).toEqual({ 2: 2, 10: 1 });
        expect(parsePyJson('{"2": 1, "10": 2, "a": 3}')).toEqual({ 2: 1, 10: 2, a: 3 });
    });

    it('rejects malformed input', () => {
        expect(() => parsePyJson('[1,]')).toThrow();
        expect(() => parsePyJson('{"a" 1}')).toThrow();
        expect(() => parsePyJson('"\u0001"')).toThrow();
        expect(() => parsePyJson('1 2')).toThrow(/trailing/);
    });
});

describe('pyJsonLoads', () => {
    it('round-trips key order, float literals and escapes through pyJsonDumps', () => {
        /* Expected bytes from Python: json.dumps(json.loads(text), indent=2) == text */
        const text =
            '{\n  "b": 1,\n  "2": 1.0,\n  "1": [\n    1e-05,\n    -0.0,\n    "\\u00b7"\n  ],\n  "a": {}\n}';
        expect(pyJsonDumps(pyJsonLoads(text), { indent: 2 })).toBe(text);
    });

    it('tells ints from floats', () => {
        expect(pyJsonLoads('[1, 1.5, 2E3, true, null]')).toEqual([
            1,
            new PyFloat(1.5),
            new PyFloat(2000),
            true,
            null,
        ]);
    });

    it('keeps the first position of a duplicate key with the last value, like dict', () => {
        const doc = pyJsonLoads('{"x": 1, "y": 2, "x": 3}');
        expect(doc instanceof Map ? [...doc] : doc).toEqual([
            ['x', 3],
            ['y', 2],
        ]);
    });

    it.each(['{"a": 1', '[1,]', '01', '"a\nb"', '1 2'])('rejects %j', bad => {
        expect(() => pyJsonLoads(bad)).toThrow();
    });
});
