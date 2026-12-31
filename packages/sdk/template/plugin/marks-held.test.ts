import type { Catalogue } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { HELD_MARKS } from './held-marks.js';
import plugin from './live.js';
import { marksNotHeld } from './marks-held.js';

/*
 * The packs of older games that hold no marks against their scripts yet, by pack id. A new repo's
 * list is empty and a pack is never added to it. It only shrinks: a pack here that now passes, or
 * that isn't listed any more, fails the test until it is taken off.
 */
const MARKS_NOT_HELD_YET: readonly string[] = [];

const EMPTY: Catalogue = {
    items: [],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
};

const tick = { flag: 'f' };
const made: Catalogue = {
    ...EMPTY,
    walkthrough: {
        chapters: [
            {
                id: 'c',
                title: 'C',
                steps: [
                    { id: 'enter', title: 'Enter', text: 'Go in.', done: tick },
                    { id: 'untracked', title: 'Look', text: 'Look.' },
                ],
            },
        ],
    },
    missions: [
        { id: 'story', title: 'Story', group: 'main', done: tick },
        {
            id: 'fetch',
            title: 'Fetch',
            group: 'side',
            done: tick,
            steps: [{ id: 'give', label: 'Give', done: tick }],
        },
    ],
    collectibles: [
        {
            id: 'chests',
            title: 'Chests',
            noun: 'chest',
            entries: [{ id: 'a', name: 'A', collectedBy: tick }],
        },
    ],
    reference: [
        {
            id: 'bosses',
            title: 'Bosses',
            entries: [
                { id: 'orrin', title: 'Orrin', done: tick },
                { id: 'lore', title: 'Lore' },
            ],
        },
    ],
};
const ALL = ['enter', 'story', 'fetch', 'fetch/give', 'chests', 'orrin'];

describe('a mark is held against the game’s own scripts', () => {
    it('TEMPLATE-28: names every mark no held id names, of every kind', () => {
        const none = marksNotHeld(made, []);
        expect(none.marks).toBe(6);
        expect(none.missing).toEqual([
            "step enter is held by no test of the game's own scripts",
            "mission story is held by no test of the game's own scripts",
            "side quest fetch is held by no test of the game's own scripts",
            "mission step fetch/give is held by no test of the game's own scripts",
            "chest list chests is held by no test of the game's own scripts",
            "Ref entry orrin is held by no test of the game's own scripts",
        ]);
    });

    it('TEMPLATE-28: names only the side quest that was left out, as the cartridge test left it', () => {
        const left = ALL.filter(id => id !== 'fetch');
        expect(marksNotHeld(made, left).missing).toEqual([
            "side quest fetch is held by no test of the game's own scripts",
        ]);
        expect(marksNotHeld(made, ALL)).toEqual({
            marks: 6,
            missing: [],
            said: '6 marks, 0 not held',
        });
    });

    it('TEMPLATE-28: a pack with nothing that ticks passes, and says so', () => {
        const result = marksNotHeld(EMPTY, []);
        expect(result.missing).toEqual([]);
        expect(result.said).toContain('no marks to hold');
    });

    it('TEMPLATE-28: a step with no done, and a Ref entry with none, tick nothing', () => {
        expect(marksNotHeld(made, ALL).marks).toBe(6);
    });

    it('TEMPLATE-28: every mark of every pack of this plugin is held', () => {
        const left = plugin.packs.flatMap(pack => {
            const result = marksNotHeld(pack.catalogue, HELD_MARKS[pack.id] ?? []);
            const standing = MARKS_NOT_HELD_YET.includes(pack.id);
            if (standing)
                return result.missing.length === 0
                    ? [`${pack.id}: now holds its marks: take it off MARKS_NOT_HELD_YET`]
                    : [];
            return result.missing.map(line => `${pack.id}: ${line}`);
        });
        const unlisted = MARKS_NOT_HELD_YET.filter(id => !plugin.packs.some(p => p.id === id)).map(
            id => `${id}: on MARKS_NOT_HELD_YET but not a pack of this plugin: take it off`,
        );
        /* one text, not a list: vitest's summary shortens a list to "Array(1)" and hides the game */
        expect([...left, ...unlisted].join('\n')).toBe('');
    });
});
