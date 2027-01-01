import { describe, expect, it } from 'vitest';
import { actorFilterEntryProblems } from './actor-filters.js';
import { catalogueFlagRefs } from './catalogue.js';
import { CatalogueSchema, checkCatalogue } from './catalogue-schema.js';
import type { Catalogue } from './catalogue-schema.js';
import { ActorNotesFileSchema } from '../map/actor-notes.js';
import { EnemyActorSchema } from '../types-schema.js';

const base: Catalogue = {
    items: [],
    counters: [
        { id: 'level', label: 'Level' },
        { id: 'exp', label: 'Experience' },
        { id: 'exp_next', label: 'Next level at' },
    ],
    flagSets: ['seen'],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
};

const KIND = {
    id: 'kind',
    label: 'Kind',
    choices: [{ id: 'boss', label: 'Bosses' }],
};
const AREA = {
    id: 'area',
    label: 'Area',
    startsOnHere: true as const,
    choices: [
        { id: 'hall', label: 'Hall', locationId: 'hall' },
        { id: 'tower', label: 'Tower', locationId: 'tower', revealWhen: { at: 'tower' } },
    ],
};
const withFilters = (filters: unknown): unknown => ({
    ...base,
    actorNotes: { file: 'a.json', reference: { id: 'foes', title: 'Foes', filters } },
});

const actor = { id: 'e1', label: 'Guard', x: 0, y: 0, z: 0 };

describe('MAP-115: a live enemy carries its health and a boss flag', () => {
    it('takes what is left, the full amount and the flag', () => {
        const parsed = EnemyActorSchema.parse({
            ...actor,
            health: { left: 40, full: 120 },
            boss: true,
        });
        expect(parsed.health).toEqual({ left: 40, full: 120 });
        expect(parsed.boss).toBe(true);
    });

    it('reads an enemy with neither exactly as before', () => {
        expect(EnemyActorSchema.parse(actor)).toEqual(actor);
    });

    it('takes a health with no full amount, and shows past-full values as read', () => {
        expect(EnemyActorSchema.parse({ ...actor, health: { left: 0 } }).health).toEqual({
            left: 0,
        });
        expect(
            EnemyActorSchema.parse({ ...actor, health: { left: 500, full: 100 } }).health,
        ).toEqual({ left: 500, full: 100 });
    });

    it.each([
        ['negative left', { left: -1 }],
        ['fractional left', { left: 1.5 }],
        ['zero full', { left: 1, full: 0 }],
        ['no left', { full: 10 }],
    ])('refuses %s', (_name, health) => {
        expect(EnemyActorSchema.safeParse({ ...actor, health }).success).toBe(false);
    });

    it('refuses a boss flag of false (absent is the not-boss)', () => {
        expect(EnemyActorSchema.safeParse({ ...actor, boss: false }).success).toBe(false);
    });
});

describe('MAP-116: a catalogue names its level progress counters', () => {
    const levelProgress = { toNext: 'exp_next', step: 'exp', level: 'level' };

    it('accepts named counters, a toNext alone, and none', () => {
        expect(checkCatalogue({ ...base, levelProgress })).toEqual([]);
        const alone = { ...base, levelProgress: { toNext: 'exp_next' } };
        expect(checkCatalogue(alone)).toEqual([]);
        expect(CatalogueSchema.parse(alone).levelProgress?.step).toBeUndefined();
        expect(checkCatalogue(base)).toEqual([]);
        expect(CatalogueSchema.parse(base).levelProgress).toBeUndefined();
    });

    it.each(['toNext', 'step', 'level'] as const)('reports an unknown %s counter', key => {
        const problems = checkCatalogue({
            ...base,
            levelProgress: { ...levelProgress, [key]: 'nope' },
        });
        expect(problems).toEqual([`levelProgress.${key}: unknown counter "nope"`]);
    });

    it('refuses a missing toNext and an extra key', () => {
        const missing = { ...base, levelProgress: { step: 'exp' } };
        expect(CatalogueSchema.safeParse(missing).success).toBe(false);
        const extra = { ...base, levelProgress: { ...levelProgress, x: 1 } };
        expect(CatalogueSchema.safeParse(extra).success).toBe(false);
    });
});

describe('QUEST-20: the list of enemies names its filters', () => {
    it('accepts several kinds of filter, and a list with none', () => {
        expect(checkCatalogue(withFilters([KIND, AREA]))).toEqual([]);
        expect(checkCatalogue(withFilters(undefined))).toEqual([]);
    });

    it('refuses an empty list of filters, a filter with no choices and too many kinds', () => {
        expect(CatalogueSchema.safeParse(withFilters([])).success).toBe(false);
        expect(CatalogueSchema.safeParse(withFilters([{ ...KIND, choices: [] }])).success).toBe(
            false,
        );
        const many = Array.from({ length: 7 }, (_v, i) => ({ ...KIND, id: `k${i}` }));
        expect(CatalogueSchema.safeParse(withFilters(many)).success).toBe(false);
    });

    it('reports a repeated filter id and a repeated choice id', () => {
        expect(checkCatalogue(withFilters([KIND, KIND]))).toEqual([
            'duplicate actor filter id "kind"',
        ]);
        const twice = { ...KIND, choices: [KIND.choices[0], KIND.choices[0]] };
        expect(checkCatalogue(withFilters([twice]))).toEqual([
            'actor filter kind: duplicate choice id "boss"',
        ]);
    });

    it('reports a filter that starts on here with no place to start on', () => {
        const noPlace = { ...KIND, startsOnHere: true };
        expect(checkCatalogue(withFilters([noPlace]))).toEqual([
            'actor filter kind: starts on here but no choice names a locationId',
        ]);
    });
});

describe('QUEST-21: an enemy says which choices it is in', () => {
    const parsed = CatalogueSchema.parse(withFilters([KIND, AREA]));
    const filters = parsed.actorNotes?.reference?.filters;
    const file = (entry: unknown) => ActorNotesFileSchema.parse({ actors: { guard: entry } });

    it('takes several choices of one filter, and an entry with none', () => {
        const f = file({ filters: { kind: ['boss'], area: ['hall', 'tower'] } });
        expect(f.actors.guard?.filters).toEqual({ kind: ['boss'], area: ['hall', 'tower'] });
        expect(actorFilterEntryProblems(filters, f)).toEqual([]);
        expect(actorFilterEntryProblems(filters, file({ hp: 3 }))).toEqual([]);
    });

    it('refuses a filter naming no choice', () => {
        const empty = { actors: { guard: { filters: { kind: [] } } } };
        expect(ActorNotesFileSchema.safeParse(empty).success).toBe(false);
    });

    it('reports an unknown filter and an unknown choice', () => {
        expect(actorFilterEntryProblems(filters, file({ filters: { zone: ['x'] } }))).toEqual([
            'actor guard: unknown filter "zone"',
        ]);
        const bad = file({ filters: { area: ['hall', 'moat'] } });
        expect(actorFilterEntryProblems(filters, bad)).toEqual([
            'actor guard: filter area has no choice "moat"',
        ]);
        expect(actorFilterEntryProblems(undefined, file({ filters: { kind: ['boss'] } }))).toEqual([
            'actor guard: unknown filter "kind"',
        ]);
    });
});

describe('QUEST-22: a choice may be held back by a condition', () => {
    it('keeps the condition on the choice', () => {
        const parsed = CatalogueSchema.parse(withFilters([AREA]));
        expect(parsed.actorNotes?.reference?.filters?.[0]?.choices[1]?.revealWhen).toEqual({
            at: 'tower',
        });
    });

    it('reports a condition naming what the pack does not declare', () => {
        const hidden = {
            ...AREA,
            choices: [
                { id: 'tower', label: 'Tower', revealWhen: { has: 'nope' }, locationId: 'tower' },
            ],
        };
        const problems = checkCatalogue(withFilters([hidden]));
        expect(problems).toEqual(['actor filter area/tower.revealWhen: unknown item "nope"']);
    });
});

describe('QUEST-60: a Ref section filter choice is held to the same check', () => {
    const section = (revealWhen: { has: string } | { flag: string }): Catalogue => ({
        ...base,
        reference: [
            {
                id: 'enemies',
                title: 'Enemies',
                filters: [
                    {
                        id: 'kind',
                        label: 'Kind',
                        choices: [{ id: 'late', label: 'Late', revealWhen }],
                    },
                ],
                entries: [{ id: 'a', title: 'A', summary: 'x', filters: { kind: ['late'] } }],
            },
        ],
    });

    it('refuses a bad id in a section filter and reads its flags', () => {
        expect(checkCatalogue(section({ has: 'nope' }))).toEqual([
            'reference enemies filter kind/late.revealWhen: unknown item "nope"',
        ]);
        expect([...catalogueFlagRefs(section({ flag: 'seen' }))]).toEqual(['seen']);
    });
});

describe('QUEST-98: a choice may stand for several places', () => {
    const several = {
        id: 'area',
        label: 'Area',
        startsOnHere: true as const,
        choices: [{ id: 'tower', label: 'Tower', locationIds: ['tower', 'tower_top'] }],
    };

    it('QUEST-98: a choice with locationIds is a place for a filter that starts on here', () => {
        expect(checkCatalogue(withFilters([several]))).toEqual([]);
        expect(CatalogueSchema.safeParse(withFilters([several])).success).toBe(true);
    });

    it('QUEST-98: a choice naming both locationId and locationIds, or an empty list, is refused', () => {
        const both = { ...several, choices: [{ ...several.choices[0], locationId: 'tower' }] };
        const empty = { ...several, choices: [{ id: 'tower', label: 'Tower', locationIds: [] }] };
        expect(CatalogueSchema.safeParse(withFilters([both])).success).toBe(false);
        expect(CatalogueSchema.safeParse(withFilters([empty])).success).toBe(false);
    });
});
