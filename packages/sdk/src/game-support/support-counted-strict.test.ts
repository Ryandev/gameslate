import { describe, expect, it } from 'vitest';
import type { GamePack } from '../pack/pack.js';
import type { ReferenceEntry } from '../guide.js';
import { SAMPLE_PACK } from './testing/sample-game.js';
import {
    compareWithCount,
    countedMarks,
    notCheckedLines,
    notMetWhenEmpty,
    type CountedMarks,
} from './support-counted.js';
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

    it.each(states.flatMap(s => marks.map(m => [s, m] as const)))(
        'SUPPORT-56: a record marked %s against a count of %s comes out as it went in',
        (state, mark) => {
            const features: Features = Object.freeze({
                'items.details': Object.freeze({ state }),
                'chat.suggestions': Object.freeze({ state }),
            });
            const before = JSON.stringify(features);
            const { problems } = compareWithCount(features, {
                'items.details': mark,
                'chat.suggestions': mark,
            });
            expect(JSON.stringify(features)).toBe(before);
            /* a problem only ever says a record is above the count, never below it */
            const isAbove = state !== 'na' && rank[state] > rank[mark];
            expect(isAbove || problems.length === 0).toBe(true);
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

describe('SUPPORT-58: ref.moveButtons reads the controls page too', () => {
    const manual = {
        sections: [
            { id: 'a', title: 'Moves', kind: 'moves' as const, ref: 'moves' },
            {
                id: 'b',
                title: 'Controls',
                kind: 'controls' as const,
                ref: 'controls',
                pad: 'xbox' as const,
            },
        ],
    };

    it('SUPPORT-58: a controls entry that names buttons counts as a move with its buttons', () => {
        const reference = [
            section('moves', [entry('m1'), entry('m2'), entry('m3'), entry('m4')]),
            section('controls', [
                entry('c1', { rows: [row(['A'])] }),
                entry('c2', { rows: [row(['B'])] }),
            ]),
        ];
        /* 2 of 6 is a half; the moves page alone is 0 of 4 */
        expect(count({ reference, manual })['ref.moveButtons']).toBe('partial');
    });

    it('SUPPORT-58: a controls entry with no buttons is not a move, so it takes nothing off a game', () => {
        const reference = [
            section('moves', [entry('m1', { sequence: ['A'] })]),
            section('controls', [entry('c1'), entry('c2'), entry('c3')]),
        ];
        expect(count({ reference, manual })['ref.moveButtons']).toBe('yes');
    });
});

describe('SUPPORT-59: items.counts counts the vitals bars', () => {
    const counters = [
        { id: 'hp', label: 'Health', role: 'health' as const },
        { id: 'mp', label: 'Magic', role: 'magic' as const },
        { id: 'k1', label: 'K1' },
        { id: 'k2', label: 'K2' },
    ];
    const layout = { kind: 'counters' as const, id: 'l', title: 'T', counters: ['k1', 'k2'] };

    it('SUPPORT-59: a health or magic counter is shown by the bar, drawn or not in a layout', () => {
        expect(count({ counters, inventoryLayouts: [layout] })['items.counts']).toBe('yes');
        expect(count({ counters, inventoryLayouts: [] })['items.counts']).toBe('partial');
    });

    it('SUPPORT-59: an armor or keys counter is not a bar', () => {
        const others = [
            { id: 'a', label: 'A', role: 'armor' as const },
            { id: 'k', label: 'K', role: 'keys' as const },
        ];
        expect(count({ counters: others, inventoryLayouts: [] })['items.counts']).toBe('no');
    });
});

describe('SUPPORT-60: a condition that holds on an empty save is not waiting', () => {
    const bit = { bit: { set: 's', index: 0, mask: 1 } };

    it('SUPPORT-60: not a bit is met on a new save, and a bit alone waits', () => {
        expect(notMetWhenEmpty({ not: bit })).toBe(false);
        expect(notMetWhenEmpty(bit)).toBe(true);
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

    it('SUPPORT-61: nothing is said of an id the record does not answer', () => {
        expect(
            notCheckedLines(
                { ...SAMPLE_PACK.catalogue, manual: undefined },
                features(['items.details']),
            ),
        ).toEqual([]);
    });
});
