import { describe, expect, it } from 'vitest';
import { descendantPids, parentPidFromStat } from './launch-wrapper.js';

describe('parentPidFromStat', () => {
    it.each([
        ['1234 (wine64) S 1200 1234 1234 0', 1200],
        ['77 (Game (Proton) x) R 5 77', 5],
        ['broken', null],
        ['9 (x) S notanumber', null],
    ])('%j → %j', (stat, ppid) => {
        expect(parentPidFromStat(stat)).toBe(ppid);
    });
});

describe('descendantPids', () => {
    it('walks the whole tree breadth first (Proton: steam → reaper → wine → game)', () => {
        const children = new Map([
            [1, [2, 3]],
            [2, [4]],
            [4, [5]],
            [9, [10]],
        ]);
        expect(descendantPids(1, children)).toEqual([2, 3, 4, 5]);
        expect(descendantPids(5, children)).toEqual([]);
    });
});
