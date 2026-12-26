import { describe, expect, it } from 'vitest';
import { checkCatalogue } from './catalogue/catalogue.js';
import { ReferenceSectionSchema } from './guide.js';
import { ManualSchema, manualReachProblems } from './ref-manual.js';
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
