import { describe, expect, it } from 'vitest';
import type { GamePack } from '../pack/pack.js';
import type { ReferenceEntry } from '../guide.js';
import { SAMPLE_PACK } from './testing/sample-game.js';
import {
    compareWithCount,
    countedMarks,
    notChecked,
    notCheckedLines,
    notMetOnNewSave,
    notMetWhenEmpty,
    type CountedMarks,
} from './support-counted.js';
import { COUNTED_WITH_MAPS } from './full-count/counted-ids.js';
import { countFullList } from './full-count/count-full.js';
import type { Features } from './support-features-schema.js';

/* #1320: what the count of a game's marks got wrong against marks given by hand (SUPPORT-56 to 61) */

type Cat = GamePack['catalogue'];
const count = (over: Partial<Cat>): CountedMarks =>
    countedMarks({
        pack: { catalogue: { ...SAMPLE_PACK.catalogue, ...over }, describeState: () => [] },
        capabilities: [],
    });

const entry = (id: string, over: Partial<ReferenceEntry> = {}): ReferenceEntry => ({
    id,
    title: id,
    ...over,
});
const section = (id: string, entries: ReferenceEntry[]) => ({ id, title: id, entries });
const row = (buttons: string[]) => ({ label: 'L', detail: 'D', buttons });

describe('SUPPORT-56: the count never writes a mark upward by itself', () => {
    const states = ['yes', 'partial', 'no', 'na'] as const;
    const marks = ['yes', 'partial', 'no'] as const;
    const rank = { yes: 2, partial: 1, no: 0 } as const;

    it.each(states.flatMap(recorded => marks.map(counted => [recorded, counted] as const)))(
        'SUPPORT-56: a record marked %s against a count of %s comes out as it went in, said only when above',
        (state, mark) => {
            const features: Features = Object.freeze({
                'chat.suggestions': Object.freeze({ state }),
            });
            const before = JSON.stringify(features);
            const { problems, notes } = compareWithCount(features, { 'chat.suggestions': mark });
            expect(JSON.stringify(features)).toBe(before);
            /* a problem only ever says a record is above a count that has something to show */
            const isAbove = state !== 'na' && rank[state] > rank[mark];
            const isProblem = isAbove && mark !== 'no';
            expect(problems).toHaveLength(isProblem ? 1 : 0);
            expect(problems.every(text => text.includes('chat.suggestions'))).toBe(true);
            /* a record below the count is a note at most, and one equal or above has none */
            const isBelow = state !== 'na' && rank[state] < rank[mark];
            expect(notes.length).toBeLessThanOrEqual(isBelow ? 1 : 0);
        },
    );
});

describe('SUPPORT-57: the how-to-play page is told by its page', () => {
    const catalogue = (pageTitle: string, pageRef: string): Partial<Cat> => ({
        reference: [
            section(pageRef, [entry('buttons'), entry('hearts')]),
            section('cast', [
                entry('p1', { icon: 'p1', revealWhen: { flag: 'f' } }),
                entry('p2', { icon: 'p2', revealWhen: { flag: 'f' } }),
            ]),
        ],
        manual: {
            sections: [
                { id: 'a', title: pageTitle, kind: 'people', ref: pageRef },
                { id: 'b', title: 'Cast', kind: 'people', ref: 'cast' },
            ],
        },
    });

    it('SUPPORT-57: the entries of a page called How to play are not counted as people', () => {
        /* two people, both waiting: a yes; the page's own two entries are not people */
        expect(count(catalogue('How to play', 'howto'))['ref.fillsInAsYouPlay']).toBe('yes');
    });

    it('SUPPORT-57: a page called something else keeps its entries in the count', () => {
        expect(count(catalogue('Moves', 'moves'))['ref.fillsInAsYouPlay']).toBe('partial');
    });

    it('SUPPORT-57: an entry titled How to play on a people page is an entry like any other', () => {
        const reference = [
            section('cast', [
                entry('p1', { icon: 'p1', revealWhen: { flag: 'f' } }),
                entry('h', { title: 'How to play the game' }),
            ]),
        ];
        const manual = {
            sections: [{ id: 'c', title: 'Cast', kind: 'people' as const, ref: 'cast' }],
        };
        expect(count({ reference, manual })['ref.fillsInAsYouPlay']).toBe('partial');
    });
});

describe('SUPPORT-57: each place that names the page is read, and only a title that is the page', () => {
    const people = (manualTitle: string, id: string, title: string) => {
        const reference = [
            { id, title, entries: [entry('a'), entry('b')] },
            section('cast', [
                entry('p1', { icon: 'p1', revealWhen: { flag: 'f' } }),
                entry('p2', { icon: 'p2', revealWhen: { flag: 'f' } }),
            ]),
        ];
        const manual = {
            sections: [
                { id: 'm1', title: manualTitle, kind: 'people' as const, ref: id },
                { id: 'm2', title: 'Cast', kind: 'people' as const, ref: 'cast' },
            ],
        };
        return count({ reference, manual })['ref.fillsInAsYouPlay'];
    };

    it('SUPPORT-57: the Reference section id says how to play', () => {
        expect(people('Guide', 'how-to-play', 'Guide')).toBe('yes');
    });

    it('SUPPORT-57: the Reference section title says how to play', () => {
        expect(people('Guide', 'g', 'How to play: the basics')).toBe('yes');
    });

    it('SUPPORT-57: a title that has the words in another sense is a people page', () => {
        expect(people('Characters: how to play as each', 'g', 'Characters')).toBe('partial');
        expect(people('Guide', 'g', 'Who to play, and how to play as each')).toBe('partial');
    });
});

describe('SUPPORT-58: ref.moveButtons reads the controls page too, where there is a moves page', () => {
    const movesPage = { id: 'a', title: 'Moves', kind: 'moves' as const, ref: 'moves' };
    const controlsPage = {
        id: 'b',
        title: 'Controls',
        kind: 'controls' as const,
        ref: 'controls',
        pad: 'xbox' as const,
    };
    const manual = { sections: [movesPage, controlsPage] };
    const many = (total: number, make: (index: number) => ReferenceEntry) =>
        Array.from({ length: total }, (_, index) => make(index));
    const bare = (prefix: string, total: number) =>
        many(total, index => entry(`${prefix}${index}`));
    const pressed = (prefix: string, total: number) =>
        many(total, index => entry(`${prefix}${index}`, { rows: [row(['A'])] }));

    it('SUPPORT-58: a controls entry that names buttons counts as a move with its buttons', () => {
        const reference = [
            section('moves', bare('m', 4)),
            section('controls', [
                entry('c1', { rows: [row(['A'])] }),
                entry('c2', { rows: [row(['B'])] }),
            ]),
        ];
        /* 2 of 6 is a half; the moves page alone is 0 of 4 */
        expect(count({ reference, manual })['ref.moveButtons']).toBe('partial');
    });

    it('SUPPORT-58: a controls page alone, with no moves page, is a half at most', () => {
        const only = { sections: [controlsPage] };
        const all = [section('controls', pressed('c', 5))];
        expect(count({ reference: all, manual: only })['ref.moveButtons']).toBe('partial');
        const some = [section('controls', [...pressed('c', 1), ...bare('x', 9)])];
        expect(count({ reference: some, manual: only })['ref.moveButtons']).toBe('partial');
        const none = [section('controls', bare('c', 5))];
        expect(count({ reference: none, manual: only })['ref.moveButtons']).toBe('no');
    });

    it('SUPPORT-58: a controls entry with no buttons is not counted, a moves entry with none is', () => {
        /* 16 of 20 is a yes at the edge; plain text on the controls page leaves it there */
        const loose = [
            section('moves', bare('m', 4)),
            section('controls', [...pressed('c', 16), ...bare('x', 9)]),
        ];
        expect(count({ reference: loose, manual })['ref.moveButtons']).toBe('yes');
        /* one more move with no buttons makes it 16 of 21 */
        const moreMoves = [
            section('moves', bare('m', 5)),
            section('controls', [...pressed('c', 16), entry('loose')]),
        ];
        expect(count({ reference: moreMoves, manual })['ref.moveButtons']).toBe('partial');
    });

    it('SUPPORT-58: every move with its buttons is a yes, though most of the controls page is text', () => {
        /* Symphony of the Night's shape: moves 8 of 8, controls page 7 of 16 */
        const reference = [
            section('moves', pressed('m', 8)),
            section('controls', [...pressed('c', 7), ...bare('x', 9)]),
        ];
        expect(count({ reference, manual })['ref.moveButtons']).toBe('yes');
    });

    it('SUPPORT-58: a moves entry that names the same entry as the controls page counts once', () => {
        const shared = entry('s', { sequence: ['A'] });
        const reference = [section('moves', [shared]), section('controls', [shared])];
        expect(count({ reference, manual })['ref.moveButtons']).toBe('yes');
    });
});

describe('SUPPORT-59: items.counts counts the vitals bars that would be drawn', () => {
    const counters = [
        { id: 'hp', label: 'Health', role: 'health' as const, max: 100 },
        { id: 'mp', label: 'Magic', role: 'magic' as const, max: 'mpMax' },
        { id: 'mpMax', label: 'Max magic' },
        { id: 'k1', label: 'K1' },
    ];

    it('SUPPORT-59: a health or magic counter with a maximum is shown by the bar, in a layout or not', () => {
        /* hp and mp by the bar, mpMax and k1 by nothing: 2 of 4; k1 in a layout: 3 of 4 */
        expect(count({ counters, inventoryLayouts: [] })['items.counts']).toBe('partial');
        const layout = {
            kind: 'counters' as const,
            id: 'l',
            title: 'T',
            counters: ['k1', 'mpMax'],
        };
        expect(count({ counters, inventoryLayouts: [layout] })['items.counts']).toBe('yes');
    });

    it('SUPPORT-59: a health counter with no maximum is no bar, and a layout is needed', () => {
        const noMax = [{ id: 'hp', label: 'Health', role: 'health' as const }];
        expect(count({ counters: noMax, inventoryLayouts: [] })['items.counts']).toBe('no');
        const zero = [{ id: 'hp', label: 'Health', role: 'health' as const, max: 0 }];
        expect(count({ counters: zero, inventoryLayouts: [] })['items.counts']).toBe('no');
        const drawn = { kind: 'counters' as const, id: 'l', title: 'T', counters: ['hp'] };
        expect(count({ counters: noMax, inventoryLayouts: [drawn] })['items.counts']).toBe('yes');
    });

    it('SUPPORT-59: a maximum that names no counter of the catalogue draws no bar', () => {
        const lost = [{ id: 'hp', label: 'Health', role: 'health' as const, max: 'nowhere' }];
        expect(count({ counters: lost, inventoryLayouts: [] })['items.counts']).toBe('no');
    });

    it('SUPPORT-59: an armor or keys counter is not a bar', () => {
        const others = [
            { id: 'a', label: 'A', role: 'armor' as const, max: 5 },
            { id: 'k', label: 'K', role: 'keys' as const, max: 5 },
        ];
        expect(count({ counters: others, inventoryLayouts: [] })['items.counts']).toBe('no');
    });
});

describe('SUPPORT-60: a condition that holds on an empty save is not waiting', () => {
    const bit = { bit: { set: 's', index: 0, mask: 1 } };

    it('SUPPORT-60: not a bit is met on a new save, and a bit alone waits', () => {
        expect(notMetOnNewSave({ not: bit })).toBe(false);
        expect(notMetOnNewSave(bit)).toBe(true);
    });

    it('SUPPORT-60: an entry gated on not-a-bit is not one that fills in', () => {
        const reference = [
            section('sofar', [entry('s1', { when: { not: bit } }), entry('s2', { when: bit })]),
            section('lore', [entry('l1')]),
        ];
        const manual = {
            sections: [
                { id: 'd', title: 'Story', kind: 'story' as const, ref: 'lore', soFar: 'sofar' },
            ],
        };
        /* one of two so-far entries waits: a half */
        expect(count({ reference, manual })['ref.fillsInAsYouPlay']).toBe('partial');
    });
});

describe('SUPPORT-60: the full count keeps a flag set no state streamed as unknown', () => {
    const bit = { bit: { set: 's', index: 0, mask: 1 } };

    it('SUPPORT-60: notMetWhenEmpty, the full count own, still waits on not-a-bit', () => {
        expect(notMetWhenEmpty({ not: bit })).toBe(true);
        expect(notMetWhenEmpty({ flag: 'f' })).toBe(true);
        expect(notMetWhenEmpty({ not: { flag: 'f' } })).toBe(false);
    });

    it('SUPPORT-50: a quest available when not-a-bit is hidden in the full count, as on main', () => {
        const missions = [
            { id: 'q1', title: 'First', group: 'side' as const, done: { flag: 'a' } },
            { id: 'q2', title: 'Second', group: 'side' as const, done: { flag: 'b' } },
            {
                id: 'q3',
                title: 'Third',
                group: 'side' as const,
                done: { flag: 'c' },
                availableWhen: { not: bit },
            },
        ];
        const found = countFullList({
            catalogue: { ...SAMPLE_PACK.catalogue, missions, walkthrough: undefined },
        });
        expect(found['missions.hiddenUntilReached']).toMatchObject({ have: 1, listed: 3 });
    });
});

describe('SUPPORT-61: what the count leaves out is said', () => {
    const features = (ids: string[]): Features =>
        Object.fromEntries(ids.map(id => [id, { state: 'yes' as const }]));

    it('SUPPORT-61: with no manual the Manual ids are named as not checked, and why', () => {
        const lines = notCheckedLines(
            { ...SAMPLE_PACK.catalogue, manual: undefined },
            features(['ref.moveButtons', 'ref.people', 'items.details']),
        );
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain('ref.moveButtons, ref.people');
        expect(lines[0]).toContain('no manual');
        expect(lines[0]).not.toContain('items.details');
    });

    it('SUPPORT-61: ref.people is named when no entry of a people page has a portrait', () => {
        const catalogue: Cat = {
            ...SAMPLE_PACK.catalogue,
            reference: [section('cast', [entry('p1'), entry('p2')])],
            manual: { sections: [{ id: 'c', title: 'Cast', kind: 'people', ref: 'cast' }] },
        };
        const lines = notCheckedLines(catalogue, features(['ref.people']));
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain('ref.people');
        expect(lines[0]).toContain('portrait');
    });

    it('SUPPORT-61: no id is said both as not checked and as needing the built maps', () => {
        const left = notChecked(
            { ...SAMPLE_PACK.catalogue, manual: undefined },
            features(['ref.moveButtons', 'ref.storySoFar', 'ref.backstory', 'ref.people']),
        ).flatMap(({ ids }) => ids);
        expect(left.length).toBeGreaterThan(0);
        expect(left.filter(id => COUNTED_WITH_MAPS.includes(id))).toEqual([]);
    });

    it('SUPPORT-61: nothing is said of an id the record does not answer', () => {
        expect(
            notCheckedLines(
                { ...SAMPLE_PACK.catalogue, manual: undefined },
                features(['items.details']),
            ),
        ).toEqual([]);
    });
});
