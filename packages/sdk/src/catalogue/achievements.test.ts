import { describe, expect, it } from 'vitest';
import type { Catalogue } from './catalogue.js';
import { checkCatalogue } from './catalogue.js';
import type { AchievementList } from './achievements.js';
import {
    achievementPlaceProblems,
    ACHIEVEMENT_LIMITS,
    AchievementListSchema,
    AchievementSchema,
    followConditions,
    hasAchievements,
} from './achievements.js';
import { achievementChangesAny, compareAchievementLists } from './achievement-changes.js';
import { evaluate } from '../condition.js';
import type { GameState } from '../types.js';

/* A made-up game, Lantern Vale: nothing here is from a real game or a real list. */

const base: Catalogue = {
    items: [
        { id: 'lantern', label: 'Lantern' },
        { id: 'oil_flask', label: 'Oil Flask' },
        { id: 'moth_charm', label: 'Moth Charm' },
    ],
    counters: [
        { id: 'hearts', label: 'Hearts', max: 20, amount: true },
        { id: 'moths', label: 'Moths', max: 9 },
    ],
    flagSets: ['vale'],
    inventoryLayouts: [],
    missions: [
        { id: 'find_lantern', title: 'Find the Lantern', group: 'main', done: { has: 'lantern' } },
    ],
    collectibles: [],
    reference: [
        {
            id: 'creatures',
            title: 'Creatures',
            entries: [{ id: 'marsh_wisp', title: 'Marsh Wisp' }],
        },
    ],
    walkthrough: {
        chapters: [
            {
                id: 'ch_bridge',
                title: 'The bridge',
                steps: [
                    { id: 'cross_bridge', title: 'Cross', text: 'Cross the old bridge.' },
                    { id: 'light_beacon', title: 'Beacon', text: 'Light the beacon.' },
                ],
            },
        ],
    },
    chips: [],
    pinRules: [],
};

const lanternList: AchievementList = {
    credit: { from: 'RetroAchievements', date: '2026-12-31' },
    entries: [
        {
            /* followable, a list of things, one of which can be lost */
            id: 'all_lanterns',
            title: 'Every Light',
            description: 'Light every lantern in the vale.',
            follow: {
                things: [
                    { words: 'the bridge lantern', met: { flag: 'vale_bridge_lit' } },
                    {
                        words: 'the marsh lantern',
                        met: { has: 'lantern' },
                        revealWhen: { mission: 'find_lantern' },
                        closesAfter: 'light_beacon',
                    },
                ],
            },
            easyToMiss: true,
            place: { pinId: 'bridge_pin', locationId: 'vale' },
            group: 'Lights',
        },
        {
            /* followable, once-only */
            id: 'first_light',
            title: 'First Light',
            description: 'Find the lantern.',
            follow: { once: { left: 'Find the lantern', met: { has: 'lantern' } } },
            enemy: 'marsh_wisp',
            safe: true,
            group: 'Lights',
        },
        {
            /* followable, counted */
            id: 'moth_keeper',
            title: 'Moth Keeper',
            description: 'Gather nine moths.',
            follow: { number: { counter: 'moths', target: 9, noun: 'moths' } },
            closesAfter: 'cross_bridge',
            note: 'A smaller jar may count too.',
            group: 'Moths',
        },
        {
            /* not followable, with why, and a chance no step ends */
            id: 'no_oil',
            title: 'Dry Wick',
            description: 'Finish the vale without using oil.',
            whyNot: 'The save does not record oil used.',
            closes: { by: 'Using any oil flask', soon: { has: 'oil_flask' } },
            group: 'Tricks',
        },
    ],
};

const withList = (list: unknown): unknown => ({ ...base, achievements: list });
const problemsOf = (entries: unknown[]) => checkCatalogue(withList({ entries }));

const plain = {
    id: 'a1',
    title: 'Title',
    description: 'Words.',
    whyNot: 'Cannot be read.',
};

describe('ACHIEVE-01: a catalogue may hold an achievements list', () => {
    it('ACHIEVE-01: a pack with no list validates exactly as before', () => {
        expect(checkCatalogue(base)).toEqual([]);
        expect(hasAchievements(undefined)).toBe(false);
    });

    it('ACHIEVE-01: an empty list is no list, and validates', () => {
        const empty = AchievementListSchema.parse({ entries: [] });
        expect(hasAchievements(empty)).toBe(false);
        expect(checkCatalogue(withList({ entries: [] }))).toEqual([]);
    });

    it('ACHIEVE-01: a bare empty array is the same as an empty list', () => {
        expect(AchievementListSchema.parse([])).toEqual({ entries: [] });
        expect(checkCatalogue(withList([]))).toEqual([]);
        expect(AchievementListSchema.safeParse([{ id: 'a' }]).success).toBe(false);
    });

    it('ACHIEVE-01: Lantern Vale, with every kind of row, passes the pack check', () => {
        expect(checkCatalogue(withList(lanternList))).toEqual([]);
        expect(hasAchievements(lanternList)).toBe(true);
    });

    it('ACHIEVE-01: an achievement needs an id, a title and a description', () => {
        for (const missing of ['id', 'title', 'description'] as const) {
            const { [missing]: _left, ...rest } = plain;
            expect(AchievementSchema.safeParse(rest).success, missing).toBe(false);
        }
        expect(AchievementSchema.safeParse({ ...plain, id: 'bad id' }).success).toBe(false);
    });
});

describe('ACHIEVE-02: the fields, and no others', () => {
    const unknownFields: Array<[string, unknown]> = [
        ['an achievement', { ...plain, memAddr: '0xABC' }],
        ['an achievement (badge)', { ...plain, badge: 'b.png' }],
        ['an achievement (url)', { ...plain, url: 'https://example.invalid' }],
        [
            'a place',
            {
                ...plain,
                whyNot: undefined,
                follow: { once: { left: 'x', met: { has: 'lantern' } } },
                place: { pinId: 'p', locationId: 'l', address: 1 },
            },
        ],
        [
            'closes',
            {
                ...plain,
                whyNot: undefined,
                follow: { once: { left: 'x', met: { has: 'lantern' } } },
                closes: { by: 'x', soon: { has: 'lantern' }, trigger: 1 },
            },
        ],
        [
            'a thing of a list',
            {
                ...plain,
                whyNot: undefined,
                follow: { things: [{ words: 'x', met: { has: 'lantern' }, badge: 'b.png' }] },
            },
        ],
    ];
    it.each(unknownFields)('ACHIEVE-02: an unknown field on %s fails', (_name, entry) => {
        expect(AchievementSchema.safeParse(entry).success).toBe(false);
    });

    it('ACHIEVE-02: an unknown field on the list or the credit fails', () => {
        expect(AchievementListSchema.safeParse({ entries: [], trigger: 1 }).success).toBe(false);
        expect(
            AchievementListSchema.safeParse({
                entries: [],
                credit: { from: 'RetroAchievements', date: '2026-12-31', url: 'x' },
            }).success,
        ).toBe(false);
    });

    it('ACHIEVE-02: closesAfter and closes are never both', () => {
        const both = {
            ...plain,
            closesAfter: 'cross_bridge',
            closes: { by: 'x', soon: { has: 'lantern' } },
        };
        expect(AchievementSchema.safeParse(both).success).toBe(false);
        expect(AchievementSchema.safeParse({ ...plain, closesAfter: 'cross_bridge' }).success).toBe(
            true,
        );
    });

    it('ACHIEVE-02: offWhen and offWhy come together', () => {
        const off = { offWhen: { has: 'lantern' }, offWhy: 'Not for a shuffled file.' };
        expect(AchievementListSchema.safeParse({ entries: [], ...off }).success).toBe(true);
        expect(AchievementListSchema.safeParse({ entries: [], offWhen: off.offWhen }).success).toBe(
            false,
        );
        expect(AchievementListSchema.safeParse({ entries: [], offWhy: off.offWhy }).success).toBe(
            false,
        );
    });

    it('ACHIEVE-02: the words are plain text: trimmed, not empty, no hidden character', () => {
        const words = (title: string) => AchievementSchema.safeParse({ ...plain, title }).success;
        expect(words('Fine')).toBe(true);
        for (const bad of ['', ' padded', 'padded ', 'a\u0000b', 'a‮b', 'a​b', 'x'.repeat(121)])
            expect(words(bad), JSON.stringify(bad)).toBe(false);
    });

    it('ACHIEVE-02: a line or paragraph separator, or a lone surrogate, is refused', () => {
        const words = (title: string) => AchievementSchema.safeParse({ ...plain, title }).success;
        for (const bad of ['a\u2028b', 'a\u2029b', 'a\ud800b', 'a\udc00b', 'a\ud800'])
            expect(words(bad), JSON.stringify(bad)).toBe(false);
        expect(words('a\u{1F525}b')).toBe(true);
    });

    it('ACHIEVE-02: an id is the catalogue id rule and up to its limit, in every id field', () => {
        const long = 'x'.repeat(ACHIEVEMENT_LIMITS.id + 1);
        const ok = 'x'.repeat(ACHIEVEMENT_LIMITS.id);
        const once = { once: { left: 'x', met: { has: 'lantern' } } };
        const things = (closesAfter: string) => ({
            things: [{ words: 'x', met: { has: 'lantern' }, closesAfter }],
        });
        const entries: Array<[string, (id: string) => object]> = [
            ['id', id => ({ ...plain, id })],
            ['enemy', enemy => ({ ...plain, enemy })],
            ['closesAfter', closesAfter => ({ ...plain, closesAfter })],
            [
                'counter',
                counter => ({
                    ...plain,
                    whyNot: undefined,
                    follow: { number: { counter, target: 1, noun: 'm' } },
                }),
            ],
            ['thing closesAfter', id => ({ ...plain, whyNot: undefined, follow: things(id) })],
            [
                'pinId',
                pinId => ({
                    ...plain,
                    whyNot: undefined,
                    follow: once,
                    place: { pinId, locationId: 'vale' },
                }),
            ],
            [
                'locationId',
                locationId => ({
                    ...plain,
                    whyNot: undefined,
                    follow: once,
                    place: { pinId: 'p', locationId },
                }),
            ],
        ];
        for (const [name, build] of entries) {
            expect(AchievementSchema.safeParse(build(ok)).success, name).toBe(true);
            expect(AchievementSchema.safeParse(build(long)).success, `${name} long`).toBe(false);
            expect(AchievementSchema.safeParse(build('x'.repeat(1_000_000))).success, name).toBe(
                false,
            );
            expect(AchievementSchema.safeParse(build('https://evil.example/x')).success, name).toBe(
                false,
            );
            expect(AchievementSchema.safeParse(build('has space')).success, name).toBe(false);
        }
    });
});

describe('ACHIEVE-03: follow', () => {
    const followed = (follow: unknown) =>
        AchievementSchema.safeParse({ id: 'a', title: 't', description: 'd', follow }).success;
    const cond = { has: 'lantern' };
    const shapes: Array<[string, unknown, boolean]> = [
        ['things', { things: [{ words: 'one', met: cond }] }, true],
        ['once', { once: { left: 'Do it', met: cond } }, true],
        ['number', { number: { counter: 'moths', target: 9, noun: 'moths' } }, true],
        ['empty follow', {}, false],
        ['a shape of no kind', { trigger: cond }, false],
        ['empty things', { things: [] }, false],
        [
            'two shapes at once',
            { once: { left: 'x', met: cond }, things: [{ words: 'a', met: cond }] },
            false,
        ],
        ['once without its words', { once: { met: cond } }, false],
        ['once over its limit', { once: { left: 'x'.repeat(121), met: cond } }, false],
        ['number without a noun', { number: { counter: 'moths', target: 9 } }, false],
        [
            'number with a zero target',
            { number: { counter: 'moths', target: 0, noun: 'm' } },
            false,
        ],
        [
            'number noun over its limit',
            { number: { counter: 'moths', target: 9, noun: 'x'.repeat(41) } },
            false,
        ],
        ['a thing with no condition', { things: [{ words: 'one' }] }, false],
    ];
    it.each(shapes)('ACHIEVE-03: %s', (_name, follow, ok) => {
        expect(followed(follow)).toBe(ok);
    });

    it('ACHIEVE-03: absent follow needs whyNot, and a follow refuses one', () => {
        const base3 = { id: 'a', title: 't', description: 'd' };
        const once = { once: { left: 'x', met: cond } };
        expect(AchievementSchema.safeParse(base3).success).toBe(false);
        expect(AchievementSchema.safeParse({ ...base3, whyNot: 'Not saved.' }).success).toBe(true);
        expect(AchievementSchema.safeParse({ ...base3, follow: once }).success).toBe(true);
        expect(AchievementSchema.safeParse({ ...base3, follow: once, whyNot: 'x' }).success).toBe(
            false,
        );
        expect(AchievementSchema.safeParse({ ...base3, whyNot: 'x'.repeat(201) }).success).toBe(
            false,
        );
    });

    it('ACHIEVE-03: the links are the pack conditions, read by evaluate', () => {
        const state: GameState = {
            phase: 'in_stage',
            provenance: { source: 'ram', asOf: 0 },
            locationId: 'vale',
            position: null,
            difficulty: 'normal',
            variant: 'vanilla',
            inventory: ['lantern'],
            objectives: {},
            flags: { vale_bridge_lit: false },
            counters: { moths: 4 },
            flagSets: {},
        };
        const conditions = lanternList.entries.map(a =>
            followConditions(a).map(c => evaluate(c, state)),
        );
        /* the bridge flag is clear, the lantern is held (two things); the once-only lantern is
         * held; four of nine moths; an achievement with no follow has none */
        expect(conditions).toEqual([['unmet', 'met'], ['met'], ['unmet'], []]);
        expect(evaluate({ counter: 'moths', gte: 4 }, state)).toBe('met');
    });

    it('ACHIEVE-03: followConditions gives the conditions each of the three shapes means', () => {
        const entry = (follow: object) =>
            AchievementSchema.parse({ ...plain, whyNot: undefined, follow });
        const cond = { has: 'lantern' };
        const other = { flag: 'x' };
        expect(
            followConditions(
                entry({
                    things: [
                        { words: 'a', met: cond },
                        { words: 'b', met: other },
                    ],
                }),
            ),
        ).toEqual([cond, other]);
        expect(followConditions(entry({ once: { left: 'a', met: cond } }))).toEqual([cond]);
        expect(
            followConditions(entry({ number: { counter: 'moths', target: 9, noun: 'm' } })),
        ).toEqual([{ counter: 'moths', gte: 9 }]);
        expect(followConditions(AchievementSchema.parse(plain))).toEqual([]);
    });
});

describe('ACHIEVE-04: the credit', () => {
    const credited = (credit: unknown) =>
        AchievementListSchema.safeParse({ entries: [], credit }).success;
    it.each([
        ['both parts', { from: 'RetroAchievements', date: '2026-12-31' }, true],
        ['a leap day', { from: 'RetroAchievements', date: '2028-02-29' }, true],
        ['no date', { from: 'RetroAchievements' }, false],
        ['no name', { date: '2026-12-31' }, false],
        ['another name', { from: 'Somewhere Else', date: '2026-12-31' }, false],
        ['a date in another form', { from: 'RetroAchievements', date: '31/12/2026' }, false],
        ['a day no calendar has', { from: 'RetroAchievements', date: '2026-02-30' }, false],
        ['a month no calendar has', { from: 'RetroAchievements', date: '2026-13-01' }, false],
    ])('ACHIEVE-04: %s', (_name, credit, ok) => {
        expect(credited(credit)).toBe(ok);
    });

    it('ACHIEVE-04: a list we wrote ourselves carries none', () => {
        expect(credited(undefined)).toBe(true);
    });
});

describe('ACHIEVE-05: nothing takes a trigger, a badge or an address', () => {
    it.each([
        'trigger',
        'memAddr',
        'MemAddr',
        'conditions',
        'badge',
        'badgeUrl',
        'address',
        'url',
        'codeNote',
    ])('ACHIEVE-05: a "%s" field is refused on the list, an achievement and a link', key => {
        expect(AchievementListSchema.safeParse({ entries: [], [key]: 'x' }).success).toBe(false);
        expect(AchievementSchema.safeParse({ ...plain, [key]: 'x' }).success).toBe(false);
        const once = {
            id: 'a',
            title: 't',
            description: 'd',
            follow: { once: { left: 'x', met: { has: 'lantern' }, [key]: 1 } },
        };
        expect(AchievementSchema.safeParse(once).success).toBe(false);
        const counted = {
            id: 'a',
            title: 't',
            description: 'd',
            follow: { number: { counter: 'moths', target: 1, noun: 'm', [key]: 1 } },
        };
        expect(AchievementSchema.safeParse(counted).success).toBe(false);
    });
});

describe('ACHIEVE-06: the release comparison reads words, not links', () => {
    const entry = (id: string, title = 'T', description = 'D') => ({
        id,
        title,
        description,
        whyNot: 'Cannot be read.',
    });
    const list = (entries: ReturnType<typeof entry>[], date?: string): AchievementList => ({
        ...(date ? { credit: { from: 'RetroAchievements' as const, date } } : {}),
        entries,
    });

    it('ACHIEVE-06: names each id added, removed or reworded, and the credit date', () => {
        const released = list(
            [entry('a'), entry('b'), entry('c', 'Old', 'Old words')],
            '2026-01-01',
        );
        const next = list([entry('a'), entry('c', 'New', 'Old words'), entry('d')], '2026-06-01');
        const changes = compareAchievementLists(released, next);
        expect(changes).toEqual({
            added: ['d'],
            removed: ['b'],
            reworded: ['c'],
            creditDate: { before: '2026-01-01', after: '2026-06-01' },
        });
        expect(achievementChangesAny(changes)).toBe(true);
    });

    it('ACHIEVE-06: a description alone is a rewording', () => {
        const changes = compareAchievementLists(
            list([entry('a')]),
            list([entry('a', 'T', 'Other')]),
        );
        expect(changes.reworded).toEqual(['a']);
    });

    it('ACHIEVE-06: a link, a place and a flag changed alone report nothing', () => {
        const before = lanternList;
        const after: AchievementList = {
            ...lanternList,
            entries: lanternList.entries.map(a =>
                a.id === 'all_lanterns'
                    ? {
                          ...a,
                          follow: { once: { left: 'Light them', met: { has: 'oil_flask' } } },
                          place: { pinId: 'other_pin', locationId: 'marsh' },
                          easyToMiss: false,
                          safe: true,
                          group: 'Other',
                      }
                    : a,
            ),
        };
        const changes = compareAchievementLists(before, after);
        expect(changes).toEqual({ added: [], removed: [], reworded: [], creditDate: null });
        expect(achievementChangesAny(changes)).toBe(false);
    });

    it('ACHIEVE-06: a first list is all added, and no list at all is all removed', () => {
        expect(compareAchievementLists(undefined, list([entry('a')])).added).toEqual(['a']);
        expect(compareAchievementLists(list([entry('a')]), undefined).removed).toEqual(['a']);
        expect(compareAchievementLists(undefined, undefined)).toEqual({
            added: [],
            removed: [],
            reworded: [],
            creditDate: null,
        });
    });
});

describe('ACHIEVE-07: the pack check reports what the list names that the pack lacks', () => {
    const once = (met: unknown) => ({ once: { left: 'Do it', met } });
    const followed = (id: string, extra: object = {}) => ({
        id,
        title: `Title ${id}`,
        description: 'Words.',
        follow: once({ has: 'lantern' }),
        ...extra,
    });

    const refusals: Array<[string, unknown[], string]> = [
        [
            'an item the pack lacks',
            [followed('a', { follow: once({ has: 'ghost_item' }) })],
            'achievement a.once.met: unknown item "ghost_item"',
        ],
        [
            'a counter the pack lacks, in a link',
            [followed('a', { follow: once({ counter: 'ghost', gte: 1 }) })],
            'achievement a.once.met: unknown counter "ghost"',
        ],
        [
            'a mark set the pack does not stream',
            [followed('a', { follow: once({ bit: { set: 'ghost', index: 0, mask: 1 } }) })],
            'achievement a.once.met: undeclared flag set "ghost"',
        ],
        [
            'a byte of a mark set the pack does not stream',
            [followed('a', { follow: once({ byte: { set: 'ghost', index: 0, eq: 1 } }) })],
            'achievement a.once.met: undeclared flag set "ghost"',
        ],
        [
            'a mission the pack lacks',
            [followed('a', { follow: once({ mission: 'ghost' }) })],
            'achievement a.once.met: unknown mission "ghost"',
        ],
        [
            'an item in a thing of a list',
            [followed('a', { follow: { things: [{ words: 'x', met: { has: 'ghost_item' } }] } })],
            'achievement a.things[0].met: unknown item "ghost_item"',
        ],
        [
            'an item in a thing revealWhen',
            [
                followed('a', {
                    follow: {
                        things: [
                            {
                                words: 'x',
                                met: { has: 'lantern' },
                                revealWhen: { has: 'ghost_item' },
                            },
                        ],
                    },
                }),
            ],
            'achievement a.things[0].revealWhen: unknown item "ghost_item"',
        ],
        [
            'an item in closes.soon',
            [
                {
                    id: 'a',
                    title: 't',
                    description: 'd',
                    whyNot: 'x',
                    closes: { by: 'b', soon: { has: 'ghost_item' } },
                },
            ],
            'achievement a.closes.soon: unknown item "ghost_item"',
        ],
        [
            'an item in closes.gone',
            [
                {
                    id: 'a',
                    title: 't',
                    description: 'd',
                    whyNot: 'x',
                    closes: { by: 'b', soon: { has: 'lantern' }, gone: { has: 'ghost_item' } },
                },
            ],
            'achievement a.closes.gone: unknown item "ghost_item"',
        ],
        [
            'a counter the pack lacks, counted',
            [
                followed('a', {
                    follow: { number: { counter: 'ghost', target: 3, noun: 'things' } },
                }),
            ],
            'achievement a.number: unknown counter "ghost"',
        ],
        [
            'an enemy that is not a Ref entry',
            [followed('a', { enemy: 'ghost_enemy' })],
            'achievement a.enemy: "ghost_enemy" is not a Ref entry',
        ],
        [
            'a closesAfter that is not a step',
            [followed('a', { closesAfter: 'ghost_step' })],
            'achievement a.closesAfter: "ghost_step" is not a walkthrough step',
        ],
        [
            'a thing closesAfter that is not a step',
            [
                followed('a', {
                    follow: {
                        things: [
                            { words: 'x', met: { has: 'lantern' }, closesAfter: 'ghost_step' },
                        ],
                    },
                }),
            ],
            'achievement a.things[0].closesAfter: "ghost_step" is not a walkthrough step',
        ],
        [
            'two achievements with one id',
            [followed('a'), followed('a')],
            'duplicate achievement id "a"',
        ],
        [
            'a mission that is a step id (wrong kind)',
            [followed('a', { closesAfter: 'find_lantern' })],
            'achievement a.closesAfter: "find_lantern" is not a walkthrough step',
        ],
    ];
    it.each(refusals)('ACHIEVE-07: %s', (_name, entries, problem) => {
        expect(problemsOf(entries)).toEqual([problem]);
    });

    it('ACHIEVE-07: an enemy is a Ref entry only: an item-guide entry is refused', () => {
        const guided = {
            ...base,
            itemGuide: [{ id: 'guide_only_entry', title: 'Guide only', item: 'lantern' }],
            achievements: { entries: [followed('a', { enemy: 'guide_only_entry' })] },
        };
        expect(checkCatalogue(guided)).toEqual([
            'achievement a.enemy: "guide_only_entry" is not a Ref entry',
        ]);
        expect(problemsOf([followed('a', { enemy: 'marsh_wisp' })])).toEqual([]);
    });

    it('ACHIEVE-07: a plain flag link is read, and no pack check names a flag (as on main)', () => {
        expect(problemsOf([followed('a', { follow: once({ flag: 'ghost' }) })])).toEqual([]);
    });

    it('ACHIEVE-07: a place of the wrong shape is refused', () => {
        for (const place of [
            { pinId: 'p' },
            { locationId: 'l' },
            { pinId: '', locationId: 'l' },
            { pinId: 'https://evil.example/x', locationId: 'l' },
            { pinId: 'p', locationId: 'x'.repeat(1_000_000) },
            'p',
            {},
        ]) {
            const problems = problemsOf([followed('a', { place })]);
            expect(problems.length, JSON.stringify(place)).toBeGreaterThan(0);
            expect(problems[0]).toMatch(/^schema: achievements\.entries\.0\.place/);
        }
        expect(problemsOf([followed('a', { place: { pinId: 'p', locationId: 'l' } })])).toEqual([]);
    });

    it("ACHIEVE-07: a pin in the pack's own registry that is not one of it is reported", () => {
        const list = AchievementListSchema.parse({
            entries: [
                followed('a', { place: { pinId: 'bridge_pin', locationId: 'vale' } }),
                followed('b', { place: { pinId: 'ghost_pin', locationId: 'vale' } }),
                followed('c', { place: { pinId: 'bridge_pin', locationId: 'ghost_place' } }),
                followed('d'),
            ],
        });
        expect(
            achievementPlaceProblems(list, [{ locationId: 'vale', pinIds: ['bridge_pin'] }]),
        ).toEqual([
            'achievement b.place: "vale" has no pin "ghost_pin"',
            'achievement c.place: no place "ghost_place"',
        ]);
        expect(achievementPlaceProblems(undefined, [])).toEqual([]);
    });

    it('ACHIEVE-07: a link written as a named condition is checked too', () => {
        const named = {
            ...base,
            conditions: { has_ghost: { has: 'ghost_item' } },
            achievements: { entries: [followed('a', { follow: once({ ref: 'has_ghost' }) })] },
        };
        /* a name's own chain is checked once, where it is written (as for every other condition) */
        expect(checkCatalogue(named)).toEqual(['condition has_ghost: unknown item "ghost_item"']);
    });
});
