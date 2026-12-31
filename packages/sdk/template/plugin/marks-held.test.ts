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
const ALL = [
    'step:c/enter',
    'mission:story',
    'mission:fetch',
    'mission-step:fetch/give',
    'chest:chests',
    'ref:bosses/orrin',
];
const line = (what: string, key: string) =>
    `${what} ${key} is held by no test of the game's own scripts: name "${key}" in HELD_MARKS`;

describe('a mark is held against the game’s own scripts', () => {
    it('TEMPLATE-28: names every mark no held name covers, of every kind', () => {
        const none = marksNotHeld(made, []);
        expect(none.marks).toBe(6);
        expect(none.missing).toEqual([
            line('step', 'step:c/enter'),
            line('mission', 'mission:story'),
            line('side quest', 'mission:fetch'),
            line('mission step', 'mission-step:fetch/give'),
            line('chest list', 'chest:chests'),
            line('Ref entry', 'ref:bosses/orrin'),
        ]);
    });

    it('TEMPLATE-28: names only the side quest that was left out, as the cartridge test left it', () => {
        const left = ALL.filter(id => id !== 'mission:fetch');
        expect(marksNotHeld(made, left).missing).toEqual([line('side quest', 'mission:fetch')]);
        expect(marksNotHeld(made, ALL)).toEqual({
            marks: 6,
            missing: [],
            notCheckable: [],
            said: '6 marks, 0 not held',
        });
    });

    it('TEMPLATE-28: a name held for one kind or section clears no other that shares its id', () => {
        const step = (id: string) => ({ id, title: 'Fetch', text: 'Fetch.', done: tick });
        const twins: Catalogue = {
            ...made,
            walkthrough: {
                chapters: [
                    { id: 'c', title: 'C', steps: [step('fetch')] },
                    { id: 'd', title: 'D', steps: [step('fetch')] },
                ],
            },
            reference: [
                { id: 'bosses', title: 'B', entries: [{ id: 'x', title: 'X', done: tick }] },
                { id: 'notes', title: 'N', entries: [{ id: 'x', title: 'X', done: tick }] },
            ],
        };
        const held = ['mission:fetch', 'step:c/fetch', 'ref:bosses/x'];
        expect(marksNotHeld(twins, held).missing).toEqual([
            line('step', 'step:d/fetch'),
            line('mission', 'mission:story'),
            line('mission step', 'mission-step:fetch/give'),
            line('chest list', 'chest:chests'),
            line('Ref entry', 'ref:notes/x'),
        ]);
        /* a bare id, as the old flat list held it, names nothing */
        expect(marksNotHeld(made, ['fetch', 'enter']).missing).toHaveLength(6);
    });

    it('TEMPLATE-28: a chest list read from a runtime file is named not checkable here, and must be held by its set id', () => {
        const runtime: Catalogue = {
            ...EMPTY,
            collectibles: [
                {
                    id: 'orbs',
                    title: 'Orbs',
                    noun: 'orb',
                    localSource: { file: 'o.json', key: 'k' },
                },
            ],
        };
        const result = marksNotHeld(runtime, []);
        expect(result.notCheckable).toEqual(['chest:orbs']);
        expect(result.missing.join('\n')).toContain('chest list chest:orbs is not checkable here');
        const held = marksNotHeld(runtime, ['chest:orbs']);
        expect(held.missing).toEqual([]);
        expect(held.notCheckable).toEqual(['chest:orbs']);
    });

    it('TEMPLATE-28: an item guide entry with a done is a mark, held as ref:itemGuide/<id>', () => {
        const guide: Catalogue = {
            ...EMPTY,
            itemGuide: [{ id: 'sword', title: 'Sword', done: tick }],
        };
        expect(marksNotHeld(guide, []).missing).toEqual([line('Ref entry', 'ref:itemGuide/sword')]);
        expect(marksNotHeld(guide, ['ref:itemGuide/sword']).missing).toEqual([]);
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
