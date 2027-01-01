import { describe, expect, it } from 'vitest';
import { compareByKey, compareText } from './compare-text.js';

describe('compareText', () => {
    it('orders by code unit, capitals before lower case (a locale would not)', () => {
        expect(compareText('B', 'a')).toBe(-1);
        expect(compareText('a', 'B')).toBe(1);
        expect(compareText('same', 'same')).toBe(0);
    });

    it('sorts pairs by their keys', () => {
        const pairs: Array<readonly [string, number]> = [
            ['b', 1],
            ['A', 2],
            ['a', 3],
        ];
        expect(pairs.sort(compareByKey).map(([key]) => key)).toEqual(['A', 'a', 'b']);
    });
});
