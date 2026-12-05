import { describe, expect, it } from 'vitest';
import { node } from './hint-node.js';

describe('node', () => {
    it('emits empty gates and reveals when none are given', () => {
        expect(node('h', 'loc', ['a', 'b', 'c'])).toEqual({
            id: 'h',
            locationIds: ['loc'],
            requires: {},
            excludes: {},
            reveals: [],
            isPlotSpoiler: false,
            tiers: { 1: 'a', 2: 'b', 3: 'c' },
        });
    });

    it('drops empty gates and keeps the Python key order', () => {
        const hint = node('h', 'loc', ['a', 'b', 'c'], {
            reqFlags: ['f'],
            objInc: ['obj_0'],
            objComp: [],
            minDiff: 'special_agent',
            excFlags: ['x'],
            excInv: ['i'],
            reveals: ['r'],
        });
        expect(Object.entries(hint.requires)).toEqual([
            ['minDifficulty', 'special_agent'],
            ['objectivesIncomplete', ['obj_0']],
            ['flags', ['f']],
        ]);
        expect(Object.entries(hint.excludes)).toEqual([
            ['inventory', ['i']],
            ['flags', ['x']],
        ]);
        expect(hint.reveals).toEqual(['r']);
    });
});
