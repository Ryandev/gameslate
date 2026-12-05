import { describe, expect, it } from 'vitest';
import { pyHypot, pyMin, maxBy, minBy } from './py-math.js';

describe('pyHypot', () => {
    it.each([
        /* Expected values printed by CPython 3.12 math.hypot; V8's Math.hypot is 1 ulp off on each. */
        [52.75492379532281, -48.98619485211566, 71.99117495040458],
        [80.28549152229672, -93.8820033932893, 123.52971589910811],
        [-94.91082780130785, 8.282494558699312, 95.27153273693246],
        [3, 4, 5],
        [0, 0, 0],
        [-0, 2.5, 2.5],
    ])('hypot(%f, %f) = %f', (x, y, h) => {
        expect(pyHypot(x, y)).toBe(h);
    });

    it('propagates infinity over NaN like CPython', () => {
        expect(pyHypot(Infinity, NaN)).toBe(Infinity);
        expect(pyHypot(1, NaN)).toBeNaN();
    });
});

describe('minBy / maxBy', () => {
    it('picks the first of tied keys, like Python min/max', () => {
        const items = [
            { k: 1, n: 'a' },
            { k: 0, n: 'b' },
            { k: 0, n: 'c' },
            { k: 1, n: 'd' },
        ];
        expect(minBy(items, i => i.k).n).toBe('b');
        expect(maxBy(items, i => i.k).n).toBe('a');
    });

    it('keeps the first of 0.0 and -0.0', () => {
        expect(Object.is(pyMin([0, -0]), 0)).toBe(true);
        expect(Object.is(pyMin([-0, 0]), -0)).toBe(true);
    });

    it('throws on an empty sequence', () => {
        expect(() => pyMin([])).toThrow(/empty/);
    });
});
