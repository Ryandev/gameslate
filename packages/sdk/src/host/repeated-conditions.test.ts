import { describe, expect, it } from 'vitest';
import type { Condition } from '../condition.js';
import { repeatedConditions } from './repeated-conditions.js';

/* The conditions a catalogue writes out more than once (TEMPLATE-35). */

const long: Condition = { any: [{ flag: 'a' }, { all: [{ flag: 'b' }, { has: 'c' }] }] };
const copy = () => structuredClone(long);
const LONG = JSON.stringify(long).length;

describe('repeatedConditions', () => {
    it('TEMPLATE-35: counts every copy but the first, and says where the first stands', () => {
        const catalogue = { items: [{ id: 'x' }, { when: copy() }], pins: [copy(), copy()] };
        expect(repeatedConditions(catalogue)).toEqual({
            letters: 2 * LONG,
            worst: { letters: LONG, times: 3, at: 'items.1.when' },
        });
    });

    it('TEMPLATE-35: a condition used by name is no copy, and neither is a single flag', () => {
        const rows = Array.from({ length: 9 }, () => ({
            when: { ref: 'met' },
            done: { flag: 'a' },
        }));
        expect(repeatedConditions({ conditions: { met: long }, rows })).toEqual({ letters: 0 });
        expect(repeatedConditions(undefined)).toEqual({ letters: 0 });
    });

    it('TEMPLATE-35: the worst is the one whose copies take most, not the longest or the most used', () => {
        const short: Condition = { not: { flag: 'z' } };
        const rows = [long, long, ...Array.from({ length: 20 }, () => short)];
        const found = repeatedConditions(rows);
        expect(found.worst).toMatchObject({ times: 20, at: '2' });
        expect(found.letters).toBe(LONG + 19 * JSON.stringify(short).length);
    });
});
