import { describe, expect, it } from 'vitest';
import type { Catalogue } from './catalogue/catalogue-schema.js';
import { checkCatalogue } from './catalogue/catalogue-schema.js';
import type { Condition, EvaluationContext } from './condition.js';
import type { ReferenceEntry, Walkthrough, WalkthroughChapter } from './guide-schema.js';
import { getChapterStatus, getReferenceEntryStatus, getStepStatus, referenceNow } from './guide.js';
import {
    ReferenceEntrySchema,
    ReferenceSectionSchema,
    WalkthroughChapterSchema,
    WalkthroughStepSchema,
} from './guide-schema.js';
import { findNextStep } from './next-step.js';
import type { GameState } from './types-schema.js';

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'deku_tree',
    position: null,
    inventory: ['slingshot'],
    objectives: {},
    flags: { web_burned: true, gohma_beaten: false },
    counters: {},
};
const ctx: EvaluationContext = {};

/* `unknown` comes from a flag the state doesn't carry */
const MET: Condition = { has: 'slingshot' };
const UNMET: Condition = { has: 'boomerang' };
const UNKNOWN: Condition = { flag: 'never_read' };

const entry = (extra: Partial<ReferenceEntry>): ReferenceEntry => ({
    id: 'e',
    title: 'E',
    ...extra,
});

describe('ReferenceEntrySchema: where and uses', () => {
    it('takes where to get a thing and its uses', () => {
        const e = ReferenceEntrySchema.parse({
            id: 'a',
            title: 'A',
            where: 'The shop',
            uses: ['Cuts'],
        });
        expect(e.where).toBe('The shop');
        expect(e.uses).toEqual(['Cuts']);
    });
    it.each([
        ['an empty where', { where: '' }],
        ['an empty uses list', { uses: [] }],
        ['a blank use', { uses: [''] }],
    ])('refuses %s', (_c, extra) => {
        expect(ReferenceEntrySchema.safeParse({ id: 'a', title: 'A', ...extra }).success).toBe(
            false,
        );
    });
});

describe('ReferenceSectionSchema: slots', () => {
    const section = (entries: unknown[]) => ({
        id: 's',
        title: 'S',
        slots: { columns: 3 },
        entries,
    });
    it('draws a section as slots when every entry names its item', () => {
        const s = ReferenceSectionSchema.parse(section([{ id: 'a', title: 'A', item: 'a' }]));
        expect(s.slots).toEqual({ columns: 3 });
    });
    it('QUEST-08: takes a slot with its own icon in place of an item', () => {
        const r = ReferenceSectionSchema.safeParse(
            section([
                { id: 'a', title: 'A', item: 'a' },
                { id: 'gs', title: 'Gold Skulltulas', icon: 'gs_token' },
            ]),
        );
        expect(r.success).toBe(true);
        expect(r.data?.entries[1]?.icon).toBe('gs_token');
    });
    it('QUEST-08: refuses an empty icon', () => {
        expect(ReferenceEntrySchema.safeParse({ id: 'a', title: 'A', icon: '' }).success).toBe(
            false,
        );
    });
    it('refuses a slot without an item or an icon, naming the entry', () => {
        const r = ReferenceSectionSchema.safeParse(
            section([
                { id: 'a', title: 'A', item: 'a' },
                { id: 'b', title: 'B' },
            ]),
        );
        expect(r.success).toBe(false);
        expect(r.error?.issues[0]?.path).toEqual(['entries', 1, 'item']);
        expect(r.error?.issues[0]?.message).toContain('(b)');
    });
});

describe('getReferenceEntryStatus', () => {
    it.each<[string, Partial<ReferenceEntry>, string]>([
        ['its own condition met', { done: MET }, 'done'],
        ['its own condition unmet', { done: UNMET }, 'not_done'],
        ['its own condition unknown', { done: UNKNOWN }, 'untracked'],
        ['an item the player owns', { item: 'slingshot' }, 'done'],
        ['an item the player lacks', { item: 'boomerang' }, 'not_done'],
        ['its condition over owning its item', { item: 'slingshot', done: UNMET }, 'not_done'],
        ['neither: nothing says', {}, 'untracked'],
    ])('%s', (_, extra, want) => {
        expect(getReferenceEntryStatus(entry(extra), state, ctx)).toBe(want);
    });
});

const step = (id: string, done?: Condition) => ({ id, title: id, text: `Do ${id}.`, done });
const chapter = (id: string, ...steps: ReturnType<typeof step>[]): WalkthroughChapter => ({
    id,
    title: id,
    steps,
});

describe('getStepStatus', () => {
    it.each<[string, Condition | undefined, string]>([
        ['met', MET, 'done'],
        ['unmet', UNMET, 'not_done'],
        ['unknown', UNKNOWN, 'untracked'],
        ['no condition', undefined, 'untracked'],
    ])('%s', (_, done, want) => {
        expect(getStepStatus(step('s', done), state, ctx)).toBe(want);
    });
});

describe('getChapterStatus', () => {
    it.each<[string, WalkthroughChapter, string]>([
        ['every tracked step done', chapter('c', step('a', MET), step('b')), 'done'],
        ['one tracked step left', chapter('c', step('a', MET), step('b', UNMET)), 'not_done'],
        ['no tracked step', chapter('c', step('a'), step('b', UNKNOWN)), 'untracked'],
    ])('%s', (_, ch, want) => {
        expect(getChapterStatus(ch, state, ctx)).toBe(want);
    });
});

describe('findNextStep', () => {
    const walkthrough: Walkthrough = {
        chapters: [
            chapter('forest', step('sword', MET), step('shield')),
            chapter('deku', step('climb', MET), step('look', UNKNOWN), step('gohma', UNMET)),
            chapter('castle', step('letter', UNMET)),
        ],
    };

    it('offers the first untracked step after the furthest done once no tracked one is open', () => {
        const endGame: Walkthrough = {
            chapters: [
                chapter('temple', step('arrows', MET)),
                chapter(
                    'castle',
                    step('note', UNKNOWN),
                    step('barrier', MET),
                    step('tower'),
                    step('ganon'),
                ),
            ],
        };
        const next = findNextStep(endGame, state, ctx);
        expect([next?.chapter.id, next?.step.id, next?.tracked]).toEqual([
            'castle',
            'tower',
            false,
        ]);
    });

    it("doesn't fall back to a step whose condition is only unread now", () => {
        const unread: Walkthrough = {
            chapters: [chapter('deku', step('slingshot', MET), step('gohma', UNKNOWN))],
        };
        expect(findNextStep(unread, state, ctx)).toBeNull();
    });

    it('is null with nothing done and nothing tracked open', () => {
        const blank: Walkthrough = { chapters: [chapter('forest', step('a'), step('b'))] };
        expect(findNextStep(blank, state, ctx)).toBeNull();
    });

    it('takes the first step the save says is not done, passing untracked ones', () => {
        const next = findNextStep(walkthrough, state, ctx);
        expect([next?.chapter.id, next?.step.id]).toEqual(['deku', 'gohma']);
    });

    it('passes over a chapter whose final tracked step is done', () => {
        const ahead: Walkthrough = {
            chapters: [
                chapter('forest', step('shield', UNMET), step('mido', MET)),
                chapter('deku', step('gohma', UNMET)),
            ],
        };
        const next = findNextStep(ahead, state, ctx);
        expect([next?.chapter.id, next?.step.id]).toEqual(['deku', 'gohma']);
    });

    it("isn't pulled ahead by a later chapter's step done out of order", () => {
        const early: Walkthrough = {
            chapters: [
                chapter('forest', step('sword', MET), step('mido', UNMET)),
                chapter('spirit', step('gauntlets', MET), step('twinrova', UNMET)),
            ],
        };
        const next = findNextStep(early, state, ctx);
        expect([next?.chapter.id, next?.step.id]).toEqual(['forest', 'mido']);
    });

    it('goes back to a chapter skipped for a later one', () => {
        const outOfOrder: Walkthrough = {
            chapters: [
                chapter('shadow', step('boots', UNMET), step('bongo', UNMET)),
                chapter('spirit', step('shield', MET), step('twinrova', MET)),
                chapter('castle', step('arrows', UNMET)),
            ],
        };
        const next = findNextStep(outOfOrder, state, ctx);
        expect([next?.chapter.id, next?.step.id]).toEqual(['shadow', 'boots']);
    });

    it('offers no tracked step once every chapter is behind, though an early step reads open', () => {
        const ahead: Walkthrough = {
            chapters: [chapter('forest', step('shield', UNMET), step('sword', MET), step('x'))],
        };
        const next = findNextStep(ahead, state, ctx);
        expect([next?.step.id, next?.tracked]).toEqual(['x', false]);
    });

    it('MISSIONS-36: passes over an optional chapter while another has a step to do', () => {
        const errand: Walkthrough = {
            chapters: [
                chapter('forest', step('sword', MET)),
                { ...chapter('errand', step('card', UNMET)), optional: true },
                chapter('castle', step('letter', UNMET)),
            ],
        };
        const next = findNextStep(errand, state, ctx);
        expect([next?.chapter.id, next?.step.id, next?.tracked]).toEqual([
            'castle',
            'letter',
            true,
        ]);
    });

    it('MISSIONS-36: falls back to the optional chapter once no other has a step to do', () => {
        const errand: Walkthrough = {
            chapters: [
                chapter('forest', step('sword', MET)),
                { ...chapter('errand', step('card', UNMET)), optional: true },
                chapter('castle', step('letter', MET)),
            ],
        };
        const next = findNextStep(errand, state, ctx);
        expect([next?.chapter.id, next?.step.id, next?.tracked]).toEqual(['errand', 'card', true]);
    });

    it('MISSIONS-36: with only optional chapters left it takes the first of them', () => {
        const left: Walkthrough = {
            chapters: [
                chapter('forest', step('sword', MET)),
                { ...chapter('a', step('x', UNMET)), optional: true },
                { ...chapter('b', step('y', UNMET)), optional: true },
            ],
        };
        expect(findNextStep(left, state, ctx)?.chapter.id).toBe('a');
    });

    it('MISSIONS-36: an optional chapter whose last tracked step is done is behind', () => {
        const left: Walkthrough = {
            chapters: [
                { ...chapter('a', step('x', UNMET), step('y', MET)), optional: true },
                chapter('forest', step('sword', MET)),
            ],
        };
        expect(findNextStep(left, state, ctx)?.tracked).not.toBe(true);
    });

    it('MISSIONS-36: NEXT does not stay in a half-done optional chapter', () => {
        const half: Walkthrough = {
            chapters: [
                { ...chapter('errand', step('one', MET), step('two', UNMET)), optional: true },
                chapter('castle', step('letter', UNMET)),
            ],
        };
        const next = findNextStep(half, state, ctx);
        expect([next?.chapter.id, next?.step.id]).toEqual(['castle', 'letter']);
    });

    it('MISSIONS-36: the untracked fallback prefers a chapter that is not optional', () => {
        const end: Walkthrough = {
            chapters: [
                chapter('temple', step('arrows', MET)),
                { ...chapter('errand', step('card')), optional: true },
                chapter('castle', step('tower')),
            ],
        };
        const next = findNextStep(end, state, ctx);
        expect([next?.chapter.id, next?.step.id, next?.tracked]).toEqual([
            'castle',
            'tower',
            false,
        ]);
    });

    it('MISSIONS-36: an unsaved ending beats an optional errand still to do', () => {
        const end: Walkthrough = {
            chapters: [
                chapter('temple', step('arrows', MET)),
                { ...chapter('errand', step('card', UNMET)), optional: true },
                chapter('castle', step('tower')),
            ],
        };
        const next = findNextStep(end, state, ctx);
        expect([next?.chapter.id, next?.step.id, next?.tracked]).toEqual([
            'castle',
            'tower',
            false,
        ]);
    });

    it('MISSIONS-36: a chapter takes optional, and a non-boolean is refused', () => {
        const c = { id: 'a', title: 'A', steps: [{ id: 's', title: 'S', text: 't' }] };
        expect(WalkthroughChapterSchema.parse({ ...c, optional: true }).optional).toBe(true);
        expect(WalkthroughChapterSchema.safeParse({ ...c, optional: 'yes' }).success).toBe(false);
    });

    it('MISSIONS-37: lists the unrecorded steps passed over between the furthest done and the next', () => {
        const gohma: Walkthrough = {
            chapters: [
                chapter(
                    'deku',
                    step('sling', MET),
                    step('web'),
                    step('way', UNKNOWN),
                    step('gohma'),
                ),
            ],
        };
        const next = findNextStep(gohma, state, ctx);
        expect(next?.step.id).toBe('web');
        expect(next?.passedOver).toEqual([]);
        const further: Walkthrough = {
            chapters: [
                chapter('deku', step('sling', MET), step('web', UNMET), step('way')),
                chapter('b', step('x')),
            ],
        };
        /* a tracked step is open: it is next, and nothing is passed over before it */
        expect(findNextStep(further, state, ctx)?.passedOver).toEqual([]);
        const passed: Walkthrough = {
            chapters: [
                chapter('deku', step('sling', MET), step('web'), step('way'), step('gohma')),
            ],
        };
        /* the untracked after the furthest done: the first is next, none before it */
        expect(findNextStep(passed, state, ctx)?.passedOver).toEqual([]);
    });

    it('MISSIONS-37: nothing passed over while nothing is done', () => {
        const fresh: Walkthrough = {
            chapters: [chapter('a', step('intro'), step('s2', UNMET))],
        };
        const next = findNextStep(fresh, state, ctx);
        expect(next?.step.id).toBe('s2');
        expect(next?.passedOver).toEqual([]);
    });

    it('MISSIONS-37: a tracked next step after untracked ones lists them, in order, optional chapters left out', () => {
        const wt: Walkthrough = {
            chapters: [
                chapter('a', step('sling', MET), step('web'), step('way')),
                { ...chapter('errand', step('card')), optional: true },
                chapter('b', step('door', UNMET)),
            ],
        };
        const next = findNextStep(wt, state, ctx);
        expect(next?.step.id).toBe('door');
        expect(next?.passedOver.map(s => s.id)).toEqual(['web', 'way']);
        /* the game's last fights: the first untracked is next itself, not passed over */
        const end: Walkthrough = { chapters: [chapter('a', step('sling', MET), step('web'))] };
        expect(findNextStep(end, state, ctx)?.passedOver).toEqual([]);
    });

    it('is null when every tracked step is done and nothing follows', () => {
        const done: Walkthrough = { chapters: [chapter('forest', step('x'), step('sword', MET))] };
        expect(findNextStep(done, state, ctx)).toBeNull();
    });
});

describe('referenceNow: a when keeps an entry or section out (QUEST-40, QUEST-41)', () => {
    const sections = (): ReturnType<typeof ReferenceSectionSchema.parse>[] => [
        ReferenceSectionSchema.parse({
            id: 'play',
            title: 'How to play',
            entries: [
                { id: 'a', title: 'A' },
                { id: 'b', title: 'B', when: UNMET },
                { id: 'c', title: 'C', when: MET },
                { id: 'd', title: 'D', when: UNKNOWN },
            ],
        }),
        ReferenceSectionSchema.parse({
            id: 'gone',
            title: 'Gone',
            when: UNMET,
            entries: [{ id: 'g', title: 'G' }],
        }),
        ReferenceSectionSchema.parse({
            id: 'empty',
            title: 'Empty',
            entries: [{ id: 'h', title: 'H', when: UNMET }],
        }),
    ];
    const ids = (s: ReturnType<typeof sections>) => s.map(x => [x.id, x.entries.map(e => e.id)]);

    it('QUEST-40: an unmet entry, an unmet section and a section left empty are left out', () => {
        expect(ids(referenceNow(sections(), state, ctx))).toEqual([['play', ['a', 'c', 'd']]]);
    });
    it('QUEST-41: with no state nothing is left out, and an unknown when is drawn', () => {
        expect(ids(referenceNow(sections(), null, ctx))).toEqual(ids(sections()));
        const unknownSection = [
            ReferenceSectionSchema.parse({
                id: 's',
                title: 'S',
                when: UNKNOWN,
                entries: [{ id: 'e', title: 'E' }],
            }),
        ];
        expect(ids(referenceNow(unknownSection, state, ctx))).toEqual([['s', ['e']]]);
    });
});

describe('referenceNow leaves its input alone (QUEST-46)', () => {
    const deepFreeze = <T>(v: T): T => {
        if (typeof v === 'object' && v !== null) {
            Object.values(v).forEach(deepFreeze);
            Object.freeze(v);
        }
        return v;
    };
    it('QUEST-46: drops parts of a frozen reference without changing it', () => {
        const input = deepFreeze([
            ReferenceSectionSchema.parse({
                id: 'play',
                title: 'Play',
                entries: [
                    { id: 'a', title: 'A' },
                    { id: 'b', title: 'B', when: UNMET },
                ],
            }),
        ]);
        const before = JSON.stringify(input);
        const out = referenceNow(input, state, ctx);
        expect(out[0]?.entries.map(e => e.id)).toEqual(['a']);
        expect(JSON.stringify(input)).toBe(before);
    });
});

describe('checkCatalogue: the guide', () => {
    const base: Catalogue = {
        items: [{ id: 'slingshot', label: 'Slingshot' }],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    };

    it('accepts a guide whose ids all resolve', () => {
        const cat: Catalogue = {
            ...base,
            reference: [
                {
                    id: 'items',
                    title: 'Items',
                    entries: [{ id: 'sl', title: 'Slingshot', item: 'slingshot', needs: [] }],
                },
            ],
            walkthrough: { chapters: [chapter('deku', step('climb', { has: 'slingshot' }))] },
        };
        expect(checkCatalogue(cat)).toEqual([]);
    });

    it('QUEST-97: accepts two item guide entries for one item when each has a when', () => {
        const cat: Catalogue = {
            ...base,
            itemGuide: [
                { id: 'a', title: 'A', item: 'slingshot', when: { has: 'slingshot' } },
                { id: 'b', title: 'B', item: 'slingshot', when: { not: { has: 'slingshot' } } },
            ],
        };
        expect(checkCatalogue(cat)).toEqual([]);
    });

    it.each<[string, Partial<Catalogue>, string]>([
        [
            "a reference row's unknown item",
            {
                reference: [
                    { id: 'items', title: 'I', entries: [{ id: 'b', title: 'B', item: 'bow' }] },
                ],
            },
            'reference items/b.item: unknown item "bow"',
        ],
        [
            "a step's unknown need",
            {
                walkthrough: {
                    chapters: [{ id: 'c', title: 'C', steps: [{ ...step('s'), needs: ['bow'] }] }],
                },
            },
            'walkthrough c/s.needs: unknown item "bow"',
        ],
        [
            "a step's condition naming an unknown item",
            { walkthrough: { chapters: [chapter('c', step('s', { has: 'bow' }))] } },
            'walkthrough c/s: unknown item "bow"',
        ],
        [
            "a reference row's done naming an unknown item",
            {
                reference: [
                    {
                        id: 'sec',
                        title: 'S',
                        entries: [{ id: 'f', title: 'F', done: { has: 'bow' } }],
                    },
                ],
            },
            'reference sec/f.done: unknown item "bow"',
        ],
        [
            "an item guide entry's unknown item",
            { itemGuide: [{ id: 'b', title: 'B', item: 'bow' }] },
            'reference itemGuide/b.item: unknown item "bow"',
        ],
        [
            "an item guide entry's reveal naming an unknown item",
            { itemGuide: [{ id: 's', title: 'S', item: 'slingshot', revealWhen: { has: 'bow' } }] },
            'reference itemGuide/s: unknown item "bow"',
        ],
        [
            'an item guide entry naming no item',
            { itemGuide: [{ id: 'n', title: 'N' }] },
            'itemGuide n: names no item (a slot shows it by its item)',
        ],
        [
            'two item guide entries for one item, one with a when and one without (QUEST-97)',
            {
                itemGuide: [
                    { id: 'a', title: 'A', item: 'slingshot', when: { has: 'slingshot' } },
                    { id: 'b', title: 'B', item: 'slingshot' },
                ],
            },
            'duplicate item guide item id "slingshot"',
        ],
        [
            'three item guide entries for one item, the third without a when (QUEST-97)',
            {
                itemGuide: [
                    { id: 'a', title: 'A', item: 'slingshot', when: { has: 'slingshot' } },
                    { id: 'b', title: 'B', item: 'slingshot', when: { has: 'slingshot' } },
                    { id: 'c', title: 'C', item: 'slingshot' },
                ],
            },
            'duplicate item guide item id "slingshot"',
        ],
        [
            'two item guide entries for one item',
            {
                itemGuide: [
                    { id: 'a', title: 'A', item: 'slingshot' },
                    { id: 'b', title: 'B', item: 'slingshot' },
                ],
            },
            'duplicate item guide item id "slingshot"',
        ],
        [
            "a reference entry's when naming an unknown item (QUEST-42)",
            {
                reference: [
                    {
                        id: 'sec',
                        title: 'S',
                        entries: [{ id: 'f', title: 'F', when: { has: 'bow' } }],
                    },
                ],
            },
            'reference sec/f.when: unknown item "bow"',
        ],
        [
            "a reference section's when naming an unknown item (QUEST-42)",
            {
                reference: [
                    {
                        id: 'sec',
                        title: 'S',
                        when: { has: 'bow' },
                        entries: [{ id: 'f', title: 'F' }],
                    },
                ],
            },
            'reference sec.when: unknown item "bow"',
        ],
        [
            'a step id used twice across chapters',
            { walkthrough: { chapters: [chapter('a', step('s')), chapter('b', step('s'))] } },
            'duplicate walkthrough step id "s"',
        ],
    ])('refuses %s', (_, extra, problem) => {
        expect(checkCatalogue({ ...base, ...extra })).toEqual([problem]);
    });
});

describe('a walkthrough step shows (MISSIONS-43)', () => {
    const parse = (shows: unknown) =>
        WalkthroughStepSchema.safeParse({ id: 's', title: 'S', text: 't', shows }).success;
    const cat = (shows: unknown): unknown => ({
        items: [{ id: 'slingshot', label: 'Slingshot' }],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
        walkthrough: {
            chapters: [{ ...chapter('c', step('s')), steps: [{ ...step('s'), shows }] }],
        },
    });

    it('MISSIONS-43: takes one or two entries, each an actor, an item or an icon', () => {
        expect(parse([{ actor: 'dracula' }])).toBe(true);
        expect(parse([{ actor: 'dracula' }, { item: 'slingshot' }])).toBe(true);
        expect(parse([{ icon: 'maria' }])).toBe(true);
        expect(WalkthroughStepSchema.safeParse({ id: 's', title: 'S', text: 't' }).success).toBe(
            true,
        );
    });

    it.each([
        ['an empty list', []],
        ['three entries', [{ actor: 'a' }, { actor: 'b' }, { actor: 'c' }]],
        ['an entry naming two kinds', [{ actor: 'a', icon: 'b' }]],
        ['an entry naming neither', [{}]],
        ['a key it does not know', [{ pin: 'a' }]],
    ])('MISSIONS-43: refuses %s', (_why, shows) => {
        expect(parse(shows)).toBe(false);
    });

    it('MISSIONS-43: refuses an item the catalogue does not list, and accepts one it does', () => {
        expect(checkCatalogue(cat([{ item: 'slingshot' }]))).toEqual([]);
        expect(checkCatalogue(cat([{ item: 'ghost' }]))).toEqual([
            'walkthrough c/s.shows: unknown item "ghost"',
        ]);
    });
});

describe('a mission shows (MISSIONS-59)', () => {
    const cat = (shows: unknown): unknown => ({
        items: [{ id: 'slingshot', label: 'Slingshot' }],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [{ id: 'm', title: 'M', group: 'side', done: { has: 'slingshot' }, shows }],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    });

    it('MISSIONS-59: takes one or two entries, and refuses an item the catalogue does not list', () => {
        expect(checkCatalogue(cat([{ item: 'slingshot' }, { icon: 'maria' }]))).toEqual([]);
        expect(checkCatalogue(cat([{ actor: 'x' }, { item: 'ghost' }]))).toEqual([
            'mission m.shows: unknown item "ghost"',
        ]);
    });

    it.each([
        ['an empty list', []],
        ['three entries', [{ actor: 'a' }, { actor: 'b' }, { actor: 'c' }]],
        ['an entry naming two kinds', [{ actor: 'a', icon: 'b' }]],
    ])('MISSIONS-59: refuses %s', (_why, shows) => {
        expect(checkCatalogue(cat(shows))).not.toEqual([]);
    });
});

describe('QUEST-101: an item entry says what drops it in a sentence', () => {
    it('takes droppedBy, a non-empty sentence', () => {
        const e = ReferenceEntrySchema.parse({
            id: 'a',
            title: 'A',
            item: 'a',
            droppedBy: 'Some enemies in the keep',
        });
        expect(e.droppedBy).toBe('Some enemies in the keep');
        for (const droppedBy of ['', 'x'.repeat(201)])
            expect(ReferenceEntrySchema.safeParse({ id: 'a', title: 'A', droppedBy }).success).toBe(
                false,
            );
        expect(
            ReferenceEntrySchema.safeParse({ id: 'a', title: 'A', droppedBy: 'x'.repeat(200) })
                .success,
        ).toBe(true);
    });
});
