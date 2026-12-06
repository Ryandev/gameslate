import { describe, expect, it } from 'vitest';
import { append, extent } from './arrays.js';

/* more than the sandbox's 65535 call arguments, so a spread inside either would fail there */
const MANY = 300_000;

describe('extent', () => {
    it.each([
        ['ascending', [1, 2, 3], { min: 1, max: 3 }],
        ['descending', [3, 2, 1], { min: 1, max: 3 }],
        ['extremes inside', [2, -5, 9, 0], { min: -5, max: 9 }],
        ['one value', [7], { min: 7, max: 7 }],
    ])('%s', (_, values, expected) => {
        expect(extent(values, 'xs')).toEqual(expected);
    });

    it('takes any iterable', () => {
        expect(extent(new Set([4, -1, 2]), 'xs')).toEqual({ min: -1, max: 4 });
        expect(extent(new Float32Array([0.5, -2]), 'xs')).toEqual({ min: -2, max: 0.5 });
        function* gen() {
            yield 10;
            yield 3;
        }
        expect(extent(gen(), 'xs')).toEqual({ min: 3, max: 10 });
    });

    it.each([
        ['nothing', [], 'no corner xs'],
        ['NaN', [1, NaN, 2], 'corner xs include NaN'],
        ['Infinity', [Infinity], 'corner xs include Infinity'],
        ['-Infinity', [0, -Infinity], 'corner xs include -Infinity'],
    ])('throws on %s, naming the values', (_, values, message) => {
        expect(() => extent(values, 'corner xs')).toThrow(new Error(message));
    });

    it(`folds ${MANY} values`, () => {
        const values = Array.from({ length: MANY }, (_, i) => (i * 7919) % MANY);
        expect(extent(values, 'xs')).toEqual({ min: 0, max: MANY - 1 });
    });
});

describe('append', () => {
    it('appends in order, from any iterable', () => {
        const into = [1];
        append(into, [2, 3]);
        append(into, new Set([4]));
        append(into, []);
        expect(into).toEqual([1, 2, 3, 4]);
    });

    it(`appends ${MANY} items`, () => {
        const into = ['first'];
        append(
            into,
            Array.from({ length: MANY }, (_, i) => `${i}`),
        );
        expect(into).toHaveLength(MANY + 1);
        expect(into[1]).toBe('0');
        expect(into[MANY]).toBe(`${MANY - 1}`);
    });
});
