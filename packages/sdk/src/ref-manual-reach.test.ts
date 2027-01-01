import { describe, expect, it } from 'vitest';
import { checkCatalogue } from './catalogue/catalogue-schema.js';
import { ReferenceSectionSchema } from './guide-schema.js';
import { manualReachProblems, manualSectionRevealed } from './ref-manual.js';
import { ManualSchema } from './ref-manual-schema.js';
import type { ManualRefs } from './ref-manual.js';

const sec = (id: string) =>
    ReferenceSectionSchema.parse({ id, title: id, entries: [{ id: `${id}_e`, title: id }] });
const reference = ['lore', 'so_far', 'cast', 'pad', 'relics', 'spells', 'gates'].map(sec);
const refs: ManualRefs = { reference, actorNotes: { reference: { id: 'enemies' } } };
const manual = (...sections: object[]) => ManualSchema.parse({ sections });
const story = { id: 'story', title: 'Story', kind: 'story', ref: 'lore' };
const full = {
    items: [],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    chips: [],
    pinRules: [],
    reference: [],
};

describe('REFMAN-39: every Reference section is on a manual page', () => {
    const covered = [
        story,
        { id: 'so', title: 'So', kind: 'story', ref: 'so_far' },
        { id: 'c', title: 'C', kind: 'people', ref: 'cast' },
        { id: 'p', title: 'P', kind: 'controls', ref: 'pad' },
        { id: 'r', title: 'R', kind: 'items', ref: 'relics' },
        { id: 's', title: 'S', kind: 'moves', ref: 'spells' },
        { id: 'g', title: 'G', kind: 'obstacles', ref: 'gates' },
        { id: 'b', title: 'B', kind: 'bestiary', ref: 'enemies' },
    ];
    const reach = (...sections: object[]) =>
        manualReachProblems({ ...refs, manual: manual(...sections) });

    it('a manual that names every section, and the actor list, has none left out', () => {
        /* story's soFar counts as named */
        const noSoFar = covered.filter(s => (s as { id: string }).id !== 'so');
        expect(reach(...covered)).toEqual([]);
        expect(
            reach(...noSoFar.map(s => (s.id === 'story' ? { ...s, soFar: 'so_far' } : s))),
        ).toEqual([]);
    });
    it('names a Reference section no page draws, so its text cannot be lost', () => {
        expect(reach(...covered.filter(s => (s as { id: string }).id !== 'g'))).toEqual([
            'manual: reference section "gates" is on no manual page, so its text would be lost',
        ]);
    });
    it('names the actor list when no bestiary draws it', () => {
        expect(reach(...covered.filter(s => (s as { id: string }).id !== 'b'))).toEqual([
            'manual: the actor list "enemies" is on no manual page, so its enemies would be lost',
        ]);
    });
    it('a catalogue with no manual has nothing to reach', () => {
        expect(manualReachProblems(refs)).toEqual([]);
    });
    it('is reported through checkCatalogue', () => {
        const out = checkCatalogue({
            ...full,
            reference: reference,
            manual: { sections: [story] },
        });
        expect(out.join('\n')).toContain('is on no manual page');
    });
});

describe('REFMAN-46: a manual section may hold itself back with revealWhen', () => {
    const withReveal = { ...story, revealWhen: { flag: 'seen' } };
    it('is an optional condition beside `when`, and a bad one is refused', () => {
        expect(ManualSchema.safeParse({ sections: [story] }).success).toBe(true);
        expect(ManualSchema.safeParse({ sections: [withReveal] }).success).toBe(true);
        expect(ManualSchema.safeParse({ sections: [{ ...story, revealWhen: 3 }] }).success).toBe(
            false,
        );
    });
    it.each([
        ['met', 'met', false, true],
        ['unmet', 'unmet', false, false],
        ['unknown (a title can be a spoiler)', 'unknown', false, false],
        ['unmet, the level shows everything', 'unmet', true, true],
        ['unknown, the level shows everything', 'unknown', true, true],
    ] as const)('%s', (_name, result, showsAll, shown) => {
        expect(manualSectionRevealed(withReveal, { result, showsAll })).toBe(shown);
    });
    it('no revealWhen: always shown', () => {
        for (const showsAll of [true, false])
            expect(manualSectionRevealed(story, { result: 'unmet', showsAll })).toBe(true);
    });
});

describe('REFMAN-47: a manual section’s when and revealWhen are checked like any condition', () => {
    const lore = { ...full, reference: [sec('lore')] };
    const problemsOf = (extra: object) =>
        checkCatalogue({ ...lore, manual: { sections: [{ ...story, ...extra }] } });

    it.each(['when', 'revealWhen'])('an unknown item in %s is a problem naming it', key => {
        expect(problemsOf({ [key]: { has: 'nope' } })).toEqual([
            `manual section story.${key}: unknown item "nope"`,
        ]);
    });
    it.each(['when', 'revealWhen'])('an unknown counter in %s is a problem naming it', key => {
        expect(problemsOf({ [key]: { counter: 'nope', gte: 1 } })).toEqual([
            `manual section story.${key}: unknown counter "nope"`,
        ]);
    });
    it('a known flag, and a section with neither, are fine', () => {
        expect(problemsOf({ when: { flag: 'seen' }, revealWhen: { flag: 'seen' } })).toEqual([]);
        expect(problemsOf({})).toEqual([]);
    });
});
