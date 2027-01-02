import { describe, expect, it } from 'vitest';
import { checkCatalogue } from './catalogue/catalogue.js';
import type { Condition } from './condition.js';
import { ReferenceEntrySchema, ReferenceSectionSchema } from './guide.js';
import { listedManualSections, ManualSchema, manualProblems, totalsOfAll } from './ref-manual.js';
import type { ManualRefs, ManualSection } from './ref-manual.js';

const sec = (id: string, entries: object[], extra: object = {}) =>
    ReferenceSectionSchema.parse({ id, title: id, entries, ...extra });
const e = (id: string, extra: object = {}) => ({ id, title: id, ...extra });
const reference = [
    sec('lore', [e('a')]),
    sec('so_far', [e('b')]),
    sec('cast', [e('c', { icon: 'p' })]),
    sec('pad', [e('d', { pad: 'ps' })]),
    sec('relics', [e('r', { item: 'x' })]),
    sec('spells', [e('s', { sequence: ['up'] })]),
    sec('gates', [e('g', { needs: ['x'] })]),
];
const refs: ManualRefs = { reference, actorNotes: { reference: { id: 'enemies' } } };
const manual = (...sections: object[]) => ManualSchema.parse({ sections });
const problems = (...sections: object[]) =>
    manualProblems({ ...refs, manual: manual(...sections) });
const story = { id: 'story', title: 'Story', kind: 'story', ref: 'lore' };
const parses = (v: object) => ManualSchema.safeParse(v).success;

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

describe('REFMAN-01: manual is optional and strict', () => {
    it('no manual: no problems and nothing listed', () => {
        expect(manualProblems(refs)).toEqual([]);
        expect(listedManualSections(undefined, reference, shownAll)).toEqual([]);
    });
    it('REFMAN-01: takes logo and sections only, 1 to 16 sections', () => {
        expect(parses({ sections: [story] })).toBe(true);
        expect(parses({ sections: [story], extra: 1 })).toBe(false);
        expect(parses({ sections: [] })).toBe(false);
        const many = Array.from({ length: 17 }, (_, i) => ({ ...story, id: `s${i}` }));
        expect(parses({ sections: many })).toBe(false);
        expect(parses({ sections: many.slice(1) })).toBe(true);
    });
    it('a catalogue without it checks as before', () => {
        expect(checkCatalogue(full)).toEqual([]);
        expect(checkCatalogue({ ...full, manual: { sections: [] } }).join()).toContain('manual');
    });
});

describe('REFMAN-02: a section: id, title, kind', () => {
    it('refuses an unknown kind, a stray key, a long title', () => {
        expect(parses({ sections: [{ ...story, kind: 'poster' }] })).toBe(false);
        expect(parses({ sections: [{ ...story, pad: 'ps' }] })).toBe(false);
        expect(parses({ sections: [{ ...story, title: 'x'.repeat(25) }] })).toBe(false);
        expect(parses({ sections: [{ ...story, title: '' }] })).toBe(false);
    });
    it('takes every kind', () => {
        for (const kind of ['people', 'items', 'moves', 'obstacles', 'bestiary'])
            expect(parses({ sections: [{ id: 'k', title: 'K', kind, ref: 'r' }] })).toBe(true);
    });
});

describe('REFMAN-03: the pack orders the bar', () => {
    it('keeps the order given', () => {
        const m = manual({ id: 'z', title: 'Z', kind: 'items', ref: 'relics' }, story, {
            id: 'a',
            title: 'A',
            kind: 'moves',
            ref: 'spells',
        });
        expect(listedManualSections(m, reference, shownAll).map(s => s.id)).toEqual([
            'z',
            'story',
            'a',
        ]);
    });
});

const shownAll = { shown: () => true, actorCount: 1, whenHolds: () => true };

describe('REFMAN-04: a section with nothing shown is not listed', () => {
    const m = manual(
        story,
        { id: 'r', title: 'R', kind: 'items', ref: 'relics' },
        { id: 'en', title: 'E', kind: 'bestiary', ref: 'enemies' },
        {
            id: 'os',
            title: 'O',
            kind: 'onScreen',
            picture: 'p',
            callouts: [{ label: 'L', text: 't', at: [0.5, 0.5] }],
        },
    );
    const ids = (now: Parameters<typeof listedManualSections>[2]) =>
        listedManualSections(m, reference, now).map(s => s.id);
    it('leaves out an empty page, an empty bestiary, an unmet when', () => {
        expect(ids({ ...shownAll, shown: x => x.id !== 'r', actorCount: 0 })).toEqual([
            'story',
            'os',
        ]);
        const unmet: Condition = { has: 'nothing' };
        const hold = (w: Condition | undefined) => w === undefined;
        const withWhen = manual(
            { ...story, when: unmet },
            { id: 'r', title: 'R', kind: 'items', ref: 'relics' },
        );
        expect(
            listedManualSections(withWhen, reference, { ...shownAll, whenHolds: hold }).map(
                s => s.id,
            ),
        ).toEqual(['r']);
    });
    it('REFMAN-53: an empty bestiary is listed while its own actor list awaits the maps', () => {
        const none = { ...shownAll, shown: () => false, actorCount: 0 };
        expect(ids({ ...none, actorsAwaitMaps: 'enemies' })).toContain('en');
        expect(ids({ ...none, actorsAwaitMaps: 'other' })).not.toContain('en');
        expect(ids(none)).not.toContain('en');
    });
    it('a Reference section whose when is unmet counts as empty', () => {
        const gated = [sec('lore', [e('a')], { when: { has: 'q' } })];
        const none = { ...shownAll, whenHolds: (w: Condition | undefined) => w === undefined };
        expect(listedManualSections(manual(story), gated, none)).toEqual([]);
    });
});

describe('REFMAN-04: an entry-less soFar, a bestiary with a when', () => {
    it('a story is listed by its soFar alone, and not when both are empty', () => {
        const m = manual({ ...story, soFar: 'so_far' });
        const only = (id: string) => ({ ...shownAll, shown: (x: { id: string }) => x.id === id });
        expect(listedManualSections(m, reference, only('b')).length).toBe(1);
        expect(listedManualSections(m, reference, only('a')).length).toBe(1);
        expect(listedManualSections(m, reference, only('none')).length).toBe(0);
    });
    it('a bestiary with a when is left out while it is unmet', () => {
        const m = manual({ id: 'b', title: 'B', kind: 'bestiary', ref: 'en', when: { has: 'q' } });
        const hold = (w: Condition | undefined) => w === undefined;
        expect(listedManualSections(m, reference, shownAll).length).toBe(1);
        expect(listedManualSections(m, reference, { ...shownAll, whenHolds: hold })).toEqual([]);
    });
});

describe('REFMAN-05: a section id is used once', () => {
    it('names the repeat', () => {
        const i = { id: 'i', title: 'I', kind: 'items', ref: 'relics' };
        expect(problems(i, i)).toEqual(['manual section i: id used twice']);
        expect(problems(i, i, i)).toEqual(['manual section i: id used twice']);
    });
});

describe('REFMAN-06: ref names a Reference section; bestiary the actor list', () => {
    it('refuses an unknown ref', () => {
        expect(problems({ ...story, ref: 'nope' })).toEqual([
            'manual section story: unknown reference section "nope"',
        ]);
    });
    it('bestiary needs the actor list id', () => {
        const b = (ref: string) => ({ id: 'b', title: 'B', kind: 'bestiary', ref });
        expect(problems(b('enemies'))).toEqual([]);
        expect(problems(b('lore'))).toEqual([
            'manual section b: ref "lore" is not the actor list\'s id',
        ]);
    });
});

describe('REFMAN-07: story takes soFar; one story', () => {
    it('checks soFar like ref and refuses a second story', () => {
        expect(problems({ ...story, soFar: 'so_far' })).toEqual([]);
        expect(problems({ ...story, soFar: 'nope' })[0]).toContain('unknown reference section');
        expect(problems(story, { ...story, id: 'again' })).toEqual([
            'manual: more than one story section',
        ]);
    });
});

describe('REFMAN-08: controls needs a pad', () => {
    const c = (extra: object = {}) => ({
        id: 'c',
        title: 'C',
        kind: 'controls',
        ref: 'lore',
        ...extra,
    });
    it('from the manual section, or each entry has one', () => {
        expect(problems(c())).toEqual([
            'manual section c: entry a has no pad (name one on the section, the entry or the manual section)',
        ]);
        expect(problems(c({ pad: 'ps' }))).toEqual([]);
        expect(problems(c({ ref: 'pad' }))).toEqual([]);
        expect(parses({ sections: [c({ pad: 'nes' })] })).toBe(false);
    });
});

describe('REFMAN-09: each kind needs of its entries', () => {
    const k = (kind: string, ref: string) => ({ id: kind, title: kind, kind, ref });
    it('a person or an item with no picture is drawn without: accepted', () => {
        expect(problems(k('people', 'lore'), k('items', 'lore'))).toEqual([]);
    });
    it('moves and obstacles', () => {
        expect(problems(k('moves', 'lore'))[0]).toContain('entry a needs a sequence');
        expect(problems(k('obstacles', 'lore'))[0]).toContain('entry a needs `needs`');
        expect(
            problems(
                k('people', 'cast'),
                k('items', 'relics'),
                k('moves', 'spells'),
                k('obstacles', 'gates'),
            ),
        ).toEqual([]);
    });
    it('needsText stands for needs', () => {
        const r = [sec('o', [e('z', { needsText: 'a key' })])];
        expect(
            manualProblems({ ...refs, reference: r, manual: manual(k('obstacles', 'o')) }),
        ).toEqual([]);
    });
});

describe('REFMAN-10: onScreen: a picture and callouts placed on it', () => {
    const os = (callouts: object[], extra: object = {}) => ({
        id: 'o',
        title: 'O',
        kind: 'onScreen',
        picture: 'hud',
        callouts,
        ...extra,
    });
    const callout = (extra: object = {}) => ({
        label: 'Life',
        text: 'your health',
        at: [0.5, 0.5],
        ...extra,
    });
    it('1 to 12 callouts, label 1 to 40, no ref', () => {
        expect(parses({ sections: [os([callout()])] })).toBe(true);
        expect(parses({ sections: [os([])] })).toBe(false);
        expect(parses({ sections: [os(Array.from({ length: 13 }, () => callout()))] })).toBe(false);
        expect(parses({ sections: [os([callout({ label: 'x'.repeat(41) })])] })).toBe(false);
        expect(parses({ sections: [os([callout()], { ref: 'lore' })] })).toBe(false);
        expect(parses({ sections: [os([callout({ n: 3 })])] })).toBe(false);
        expect(problems(os([callout()]))).toEqual([]);
    });
    it('a callout has its place on the picture, inside it', () => {
        const at = (v: unknown) => parses({ sections: [os([callout({ at: v })])] });
        expect(at([0, 1])).toBe(true);
        /* a callout may have no place: it is listed under the picture with no number */
        expect(at(undefined)).toBe(true);
        expect(at(null)).toBe(false);
        expect(at([0.5])).toBe(false);
        expect(at([0.5, 0.5, 0.5])).toBe(false);
        expect(at([-0.01, 0.5])).toBe(false);
        expect(at([0.5, 1.01])).toBe(false);
        expect(at(['a', 'b'])).toBe(false);
    });
    it('no two callouts on one spot', () => {
        const two = (a: number[], b: number[]) =>
            parses({ sections: [os([callout({ at: a }), callout({ at: b })])] });
        expect(two([0.1, 0.1], [0.1, 0.1])).toBe(false);
        expect(two([0.1, 0.1], [0.11, 0.1])).toBe(false);
        expect(two([0.1, 0.1], [0.5, 0.1])).toBe(true);
    });
    it('callouts with no place are never "on one spot", and any number of them is fine', () => {
        const none = (n: number) =>
            parses({ sections: [os(Array.from({ length: n }, () => callout({ at: undefined })))] });
        expect(none(3)).toBe(true);
        const mixed = [
            callout({ at: [0.1, 0.1] }),
            callout({ at: undefined }),
            callout({ at: undefined }),
        ];
        expect(parses({ sections: [os(mixed)] })).toBe(true);
    });
});

describe('REFMAN-12: the logo opens the story', () => {
    it('needs a story section', () => {
        const m = ManualSchema.parse({
            logo: 'moon',
            sections: [{ id: 'i', title: 'I', kind: 'items', ref: 'relics' }],
        });
        expect(manualProblems({ ...refs, manual: m })).toEqual([
            'manual: a logo opens the story section, and there is none',
        ]);
        expect(
            manualProblems({
                ...refs,
                manual: ManualSchema.parse({ logo: 'moon', sections: [story] }),
            }),
        ).toEqual([]);
        expect(parses({ logo: '', sections: [story] })).toBe(false);
    });
});

describe('REFMAN-13: an entry takes area', () => {
    it('1 to 40 characters', () => {
        const ok = (area: string) => ReferenceEntrySchema.safeParse(e('x', { area })).success;
        expect(ok('Marble Gallery')).toBe(true);
        expect(ok('')).toBe(false);
        expect(ok('x'.repeat(41))).toBe(false);
    });
});

describe('REFMAN-14: the bar label is short by the schema', () => {
    it('takes 24 characters and refuses 25', () => {
        expect(parses({ sections: [{ ...story, title: 'x'.repeat(24) }] })).toBe(true);
        expect(parses({ sections: [{ ...story, title: 'x'.repeat(25) }] })).toBe(false);
    });
});

describe('REFMAN-17: totals', () => {
    it('found by default, ofAll when said, nothing else', () => {
        expect(totalsOfAll(story as ManualSection)).toBe(false);
        expect(totalsOfAll({ totals: 'ofAll' })).toBe(true);
        expect(parses({ sections: [{ ...story, totals: 'found' }] })).toBe(true);
        expect(parses({ sections: [{ ...story, totals: 'ofAll' }] })).toBe(true);
        expect(parses({ sections: [{ ...story, totals: 'some' }] })).toBe(false);
    });
});

describe('a catalogue check reads the manual', () => {
    it('reports an unknown ref through checkCatalogue', () => {
        const out = checkCatalogue({ ...full, manual: { sections: [story] } });
        expect(out.join()).toContain('unknown reference section "lore"');
    });
});
