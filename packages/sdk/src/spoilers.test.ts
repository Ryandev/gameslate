import { describe, expect, it } from 'vitest';
import type { Catalogue } from './catalogue/catalogue.js';
import {
    CatalogueSchema,
    checkCatalogue,
    ItemSchema,
    MissionSchema,
    PinRuleSchema,
} from './catalogue/catalogue.js';
import type { Condition } from './condition.js';
import { WalkthroughChapterSchema, WalkthroughStepSchema } from './guide.js';
import { LandmarkSchema, LocationMetaSchema, MapLayerSchema } from './registry.js';
import {
    findPinArea,
    findPinContextRevealWhen,
    findPinHoldsRevealWhen,
    findPinRevealWhen,
    isPinFindable,
    isPinHidden,
} from './map/pins.js';
import type { SpoilerFacts, SpoilerLevel, SpoilerView } from './spoilers.js';
import {
    DEFAULT_SPOILER_LEVEL,
    SPOILER_LEVEL_LABELS,
    SPOILER_LEVELS,
    isChipWithheld,
    isFloorWithheld,
    isMissionSectionWithheld,
    namesMatcher,
    reachedAreas,
    saveReadIn,
    spoilerKey,
    spoilerProblems,
    spoilerView,
    shownNames,
    unseenNames,
} from './spoilers.js';
import type { GameState } from './types.js';
import { walkthroughReach } from './walkthrough-reach.js';

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'village',
    position: null,
    inventory: ['slingshot'],
    objectives: {},
    flags: { gate_open: true, boss_beaten: false },
    counters: {},
};
const MET: Condition = { flag: 'gate_open' };
const UNMET: Condition = { flag: 'boss_beaten' };
const UNKNOWN: Condition = { flag: 'never_read' };

const empty: Catalogue = {
    items: [],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [],
    pinRules: [],
    chips: [],
};

describe('spoilerView: what a level draws of one thing', () => {
    const find = (extra: Partial<SpoilerFacts>): SpoilerFacts => ({
        found: 'unmet',
        kind: 'find',
        ...extra,
    });
    const rows: Array<[string, SpoilerLevel, SpoilerFacts, SpoilerView]> = [
        /* SPOILERS-05 */
        ['found is shown at level 1', 'found', find({ found: 'met' }), 'shown'],
        [
            'found is shown even when its name names something unseen',
            'left',
            find({ found: 'met', namesUnseen: true }),
            'shown',
        ],
        ['not read is drawn, not tracked', 'found', find({ found: 'unknown' }), 'shown'],
        ['nothing to find is drawn at level 1', 'found', find({ found: 'none' }), 'shown'],
        ['a find not found is a "?" at level 2', 'left', find({}), 'masked'],
        ['a find not found is left out at level 1', 'found', find({}), 'withheld'],
        ['a title not reached is drawn at level 2', 'left', find({ kind: 'title' }), 'shown'],
        [
            'a title not reached is left out at level 1',
            'found',
            find({ kind: 'title' }),
            'withheld',
        ],
        [
            'anything is drawn at level 3',
            'all',
            find({ namesUnseen: true, safe: 'unmet' }),
            'shown',
        ],
        /* SPOILERS-06 */
        ['a reveal that holds draws a find at level 2', 'left', find({ safe: 'met' }), 'shown'],
        ['a reveal that holds draws a find at level 1', 'found', find({ safe: 'met' }), 'shown'],
        [
            'a reveal unmet hides a title at level 2',
            'left',
            find({ kind: 'title', safe: 'unmet' }),
            'masked',
        ],
        [
            'a reveal unread hides a title at level 2',
            'left',
            find({ kind: 'title', safe: 'unknown' }),
            'masked',
        ],
        [
            'a reveal unmet hides a thing not read',
            'left',
            find({ found: 'unknown', safe: 'unmet' }),
            'masked',
        ],
        [
            'a reveal unmet leaves a title out at level 1',
            'found',
            find({ kind: 'title', safe: 'unmet' }),
            'withheld',
        ],
        /* SPOILERS-07 */
        [
            'a name naming something unseen hides a title at level 2',
            'left',
            find({ kind: 'title', found: 'none', namesUnseen: true }),
            'masked',
        ],
        [
            'a name naming something unseen wins over a reveal',
            'left',
            find({ safe: 'met', namesUnseen: true }),
            'masked',
        ],
        /* SPOILERS-13 */
        ['a revealed thing is drawn', 'left', find({ revealed: true, namesUnseen: true }), 'shown'],
        ['a revealed thing is drawn at level 1', 'found', find({ revealed: true }), 'shown'],
    ];
    it.each(rows)('%s', (_c, level, facts, view) => {
        expect(spoilerView(level, facts)).toBe(view);
    });

    describe('SPOILERS-84: no save read (the title)', () => {
        const title = (extra: Partial<SpoilerFacts>) =>
            find({ found: 'unknown', saveRead: false, ...extra });
        it.each<[string, SpoilerLevel, Partial<SpoilerFacts>, SpoilerView]>([
            ['an item', 'left', {}, 'masked'],
            ['an item at level 1', 'found', {}, 'withheld'],
            ['a title (quest, chapter, step)', 'left', { kind: 'title' }, 'masked'],
            ['a title at level 1', 'found', { kind: 'title' }, 'withheld'],
            ['everything at level 3', 'all', {}, 'shown'],
            ['one the pack revealed', 'left', { safe: 'met' }, 'shown'],
            ['one the player revealed', 'left', { revealed: true }, 'shown'],
            ['one found anyway', 'left', { found: 'met' }, 'shown'],
            ['nothing to find (a door, a rule)', 'left', { found: 'none' }, 'shown'],
        ])('%s', (_n, level, extra, view) => {
            expect(spoilerView(level, title(extra))).toBe(view);
        });
        it('a save that is read keeps today: an unread thing is drawn, not tracked', () => {
            expect(spoilerView('left', find({ found: 'unknown', saveRead: true }))).toBe('shown');
            expect(spoilerView('left', find({ found: 'unknown' }))).toBe('shown');
        });
        it('only the title phase is no save read: loading, a cutscene, the menu and a pause keep their names', () => {
            expect(saveReadIn(null)).toBe(true);
            for (const phase of ['menu', 'loading', 'cutscene', 'in_stage', 'paused'] as const)
                expect(saveReadIn({ ...state, phase })).toBe(true);
            expect(saveReadIn({ ...state, phase: 'title' })).toBe(false);
        });
    });

    it('SPOILERS-02: a game with no level chosen is drawn at level 2', () => {
        expect(DEFAULT_SPOILER_LEVEL).toBe('left');
    });

    it('SPOILERS-54, SPOILERS-57: the middle level is named "Where to go next" and keeps its stored id, so a saved choice keeps its level', () => {
        expect(SPOILER_LEVELS).toEqual(['found', 'left', 'all']);
        expect(SPOILER_LEVEL_LABELS.left).toBe('Where to go next');
    });
});

describe('namesMatcher (SPOILERS-07, BROWSER-11)', () => {
    const names = namesMatcher(['Bow', 'Fire Temple', 'Bottle (Milk)', 'Up']);
    it.each([
        ['a whole word', 'Get the Fairy Bow', true],
        ['any case', 'the fire temple waits', true],
        ['a name ending in a bracket', 'Fill a Bottle (Milk) here', true],
        ['not inside another word', 'Beat Bowser', false],
        ['not a name under three letters', 'Look up', false],
        ['nothing named', 'Talk to the guard', false],
        ['at the very start', 'Bow and arrow', true],
        ['at the very end', 'Get the Bow', true],
        ['after punctuation', 'Get:Bow, now', true],
        ['not after a letter', 'Crossbow', false],
        ['not after a digit', 'Get 2Bow', false],
        ['not after an accented letter', 'Get éBow', false],
        ['not before an accented letter', 'Bowé is here', false],
        ['a later match after a failed one', 'Bowser, then the Bow', true],
    ])('%s', (_c, text, named) => {
        expect(names(text)).toBe(named);
    });
    it('names nothing with no names', () => {
        expect(namesMatcher([])('anything')).toBe(false);
    });
});

const chapterFor = (title: string, done: Condition) =>
    WalkthroughChapterSchema.parse({
        id: title.toLowerCase().replace(/\W+/g, '-'),
        title,
        steps: [
            { id: `${title.toLowerCase().replace(/\W+/g, '-')}-1`, title: 'Go', text: 'x', done },
        ],
    });

describe('namesMatcher with names that may be shown (SPOILERS-87)', () => {
    const held = ['Fry pan', 'Ribbon'];
    const shown = ['Thick fry pan', 'Red ribbon'];
    it.each<[string, string[], string[], string, boolean]>([
        ['inside a longer shown name', held, shown, 'Sells Thick fry pan', false],
        ['inside it, any case and a leading article', held, shown, 'the THICK FRY PAN', false],
        ['the short name alone', held, shown, 'Sells Fry pan', true],
        ['the short name alone at the start', held, shown, 'Fry pan, sold here', true],
        ['both, the short name elsewhere', held, shown, 'Thick fry pan and a Fry pan', true],
        ['both, the short name first', held, shown, 'A Fry pan and a Thick fry pan', true],
        ['two shown names, none held', held, shown, 'Thick fry pan, Red ribbon', false],
        ['a shown name inside a held one', ['Thick fry pan'], ['Fry pan'], 'Thick fry pan', true],
        ['a held name in both lists', ['Fry pan'], ['Fry pan', 'Thick fry pan'], 'Fry pan', true],
        ['a longer name only partly shown', ['Fry pan'], ['Thick fry'], 'Thick fry pan', true],
        [
            'overlap: the held name ends past the shown',
            ['Pan shop'],
            ['Fry pan'],
            'Fry pan shop',
            true,
        ],
        [
            'overlap: the held name starts before the shown',
            ['Big fry'],
            ['Fry pan'],
            'Big fry pan',
            true,
        ],
        [
            'the longest at the spot, three deep',
            ['Pan'],
            ['Fry pan', 'Thick fry pan'],
            'Thick fry pan',
            false,
        ],
        ['no shown names is as before', held, [], 'Sells Thick fry pan', true],
        ['a held name after a shown one, separate', held, shown, 'Red ribbon, Ribbon', true],
    ])('%s', (...[, heldNames, mayShow, text, named]) => {
        expect(namesMatcher(heldNames, mayShow)(text)).toBe(named);
    });
    it('keeps whole-word matching: a shown name inside a word covers nothing', () => {
        expect(namesMatcher(['Fry pan'], ['Thick fry pan'])('Rethick fry pan')).toBe(true);
    });
    it('stays fast with 2,000 names in each list', () => {
        const many = (p: string) => Array.from({ length: 2000 }, (_, i) => `${p} thing ${i}`);
        const matcher = namesMatcher(many('Held'), many('Shown'));
        const text = 'Sells Shown thing 7 and Held thing 1999 and more words to read here';
        const started = performance.now();
        for (let i = 0; i < 200; i++) expect(matcher(text)).toBe(true);
        /* not a budget (testing.md, Time under load): a scan per text, not per name */
        expect(performance.now() - started).toBeLessThan(20_000);
    });
});

const chapterA = WalkthroughChapterSchema.parse({
    id: 'a',
    title: 'Village',
    steps: [
        { id: 'a1', title: 'Get the Slingshot', text: 'x', done: { has: 'slingshot' } },
        { id: 'a2', title: 'Open the gate', text: 'x', done: UNMET },
        { id: 'a3', title: 'Cross the bridge', text: 'x', done: UNMET },
    ],
});
const chapterB = WalkthroughChapterSchema.parse({
    id: 'b',
    title: 'Fire Temple',
    steps: [{ id: 'b1', title: 'Beat the boss', text: 'x', done: UNMET }],
});

describe('walkthroughReach', () => {
    const reach = walkthroughReach({ chapters: [chapterA, chapterB] }, state, {});
    it.each([
        ['a done step', 'a1', 'met'],
        ['the next step', 'a2', 'met'],
        ['a step after the next', 'a3', 'unmet'],
        ['a step in a chapter ahead', 'b1', 'unmet'],
        ['a step it has no record of', 'zz', 'unknown'],
    ])('%s', (_c, id, result) => {
        expect(reach.step(id)).toBe(result);
    });
    it('reaches the current chapter, not the one ahead', () => {
        expect([reach.chapter('a'), reach.chapter('b')]).toEqual(['met', 'unmet']);
    });
    const chapter = (id: string, steps: { id: string; done: unknown }[]) =>
        WalkthroughChapterSchema.parse({
            id,
            title: id,
            steps: steps.map(st => ({ ...st, title: st.id, text: 'x' })),
        });
    it('reaches a chapter ahead the player finished a step of, out of order', () => {
        const out = walkthroughReach(
            { chapters: [chapterA, chapter('c', [{ id: 'c1', done: MET }])] },
            state,
            {},
        );
        expect([out.chapter('c'), out.step('c1')]).toEqual(['met', 'met']);
    });
    it('reaches every chapter and step once all are done', () => {
        const all = walkthroughReach(
            {
                chapters: [
                    chapter('d', [
                        { id: 'd1', done: MET },
                        { id: 'd2', done: MET },
                    ]),
                ],
            },
            state,
            {},
        );
        expect([all.chapter('d'), all.step('d2')]).toEqual(['met', 'met']);
    });
    it('past the last step, one whose state is not read is reached with the rest', () => {
        const last = walkthroughReach(
            {
                chapters: [
                    chapter('f', [
                        { id: 'f1', done: MET },
                        { id: 'f2', done: UNKNOWN },
                    ]),
                ],
            },
            state,
            {},
        );
        expect(last.step('f2')).toBe('met');
    });
    it('a step after the next one whose state is not read is unknown, never not reached', () => {
        const unread = walkthroughReach(
            {
                chapters: [
                    chapter('e', [
                        { id: 'e1', done: UNMET },
                        { id: 'e2', done: UNKNOWN },
                    ]),
                ],
            },
            state,
            {},
        );
        expect([unread.step('e1'), unread.step('e2')]).toEqual(['met', 'unknown']);
    });
    it('reaches nothing it can tell while no step is read or done', () => {
        const unread = walkthroughReach(
            {
                chapters: [
                    WalkthroughChapterSchema.parse({
                        id: 'c',
                        title: 'C',
                        steps: [{ id: 'c1', title: 'C1', text: 'x', done: UNKNOWN }],
                    }),
                ],
            },
            state,
            {},
        );
        expect([unread.chapter('c'), unread.step('c1')]).toEqual(['unknown', 'unknown']);
    });
});

describe('unseenNames (SPOILERS-07)', () => {
    const cat: Catalogue = {
        ...empty,
        items: [
            ItemSchema.parse({ id: 'slingshot', label: 'Slingshot' }),
            ItemSchema.parse({ id: 'hookshot', label: 'Hookshot' }),
            ItemSchema.parse({ id: 'map', label: 'Dungeon Map', revealWhen: MET }),
        ],
        missions: [
            MissionSchema.parse({
                id: 'm1',
                title: 'Rescue the Princess',
                group: 'main',
                done: UNMET,
                /* a sign the save keeps, not met: the quest is ahead (MISSIONS-21) */
                steps: [{ id: 'm1s', label: 'Find her', done: UNMET }],
            }),
            MissionSchema.parse({
                id: 'm2',
                title: 'Beat Volvagia',
                group: 'main',
                done: UNMET,
                revealWhen: UNMET,
            }),
        ],
        walkthrough: { chapters: [chapterA, chapterB] },
        reference: [
            {
                id: 'songs',
                title: 'Songs',
                entries: [
                    { id: 'lullaby', title: 'Lullaby', done: MET },
                    { id: 'bolero', title: 'Bolero', revealWhen: UNMET },
                ],
            },
        ],
    };
    const names = (level: SpoilerLevel, revealed: string[] = []) =>
        unseenNames({
            catalogue: cat,
            state,
            ctx: {},
            level,
            isRevealed: key => revealed.includes(key),
            unvisitedAreas: ['Lost Woods'],
        });
    it('keeps back at level 2 an item not found, a gated quest and Ref entry, and areas not visited', () => {
        expect(names('left').sort()).toEqual(
            ['Beat Volvagia', 'Bolero', 'Hookshot', 'Lost Woods'].sort(),
        );
    });
    it('keeps back at level 1 every quest and chapter not reached too', () => {
        expect(names('found')).toEqual(
            expect.arrayContaining(['Rescue the Princess', 'Fire Temple', 'Hookshot']),
        );
        expect(names('found')).not.toContain('Village');
        expect(names('found')).not.toContain('Dungeon Map');
    });
    it('SPOILERS-84: at the title, what the save would say is unread is kept back, by name', () => {
        const unread = ItemSchema.parse({ id: 'bow', label: 'Bow' });
        const at = (phase: GameState['phase']) =>
            unseenNames({
                catalogue: { ...cat, items: [unread] },
                state: { ...state, phase, inventoryUnread: ['bow'] },
                ctx: {},
                level: 'left',
                isRevealed: () => false,
                unvisitedAreas: [],
            });
        expect(at('title')).toContain('Bow');
        expect(at('loading')).not.toContain('Bow');
    });
    it('keeps nothing back at level 3', () => {
        expect(names('all')).toEqual([]);
    });
    it('SPOILERS-87: the names that may be shown are the rest, visited areas too', () => {
        const input = {
            catalogue: cat,
            state,
            ctx: {},
            level: 'left' as const,
            isRevealed: () => false,
            unvisitedAreas: ['Lost Woods'],
            visitedAreas: ['Kokiri Forest'],
        };
        const shown = shownNames(input);
        expect(shown).toEqual(
            expect.arrayContaining(['Slingshot', 'Dungeon Map', 'Lullaby', 'Kokiri Forest']),
        );
        /* a name is in one list only */
        expect(shown.filter(n => unseenNames(input).includes(n))).toEqual([]);
        expect(shownNames({ ...input, level: 'all' })).toEqual([]);
    });
    it('SPOILERS-87: only what the player has been told of may be shown, not a title merely drawn', () => {
        const told = chapterFor('Act II, Play Ellone', MET);
        const amy = ItemSchema.parse({ id: 'amy', label: 'Amy' });
        const ellone = ItemSchema.parse({ id: 'ellone', label: 'Ellone' });
        const ask = (level: SpoilerLevel) =>
            shownNames({
                catalogue: {
                    ...empty,
                    items: [amy, ellone],
                    missions: [
                        MissionSchema.parse({
                            id: 'q',
                            title: 'Playing as Amy',
                            group: 'main',
                            done: UNMET,
                        }),
                    ],
                    walkthrough: { chapters: [told] },
                    reference: [
                        {
                            id: 'who',
                            title: 'Who',
                            /* nobody finds these: `none` is drawn at every level but earned at none */
                            entries: [{ id: 'g', title: 'E-102 Gamma, the robot with a gun arm' }],
                        },
                    ],
                },
                state: { ...state, inventory: ['ellone'] },
                ctx: {},
                level,
                isRevealed: () => false,
                unvisitedAreas: [],
            });
        for (const level of ['found', 'left'] as const) {
            const shown = ask(level);
            expect(shown, level).not.toContain('Playing as Amy');
            expect(shown, level).not.toContain('E-102 Gamma, the robot with a gun arm');
            /* what the player holds and a chapter they are in are told of */
            expect(shown, level).toEqual(expect.arrayContaining(['Ellone', 'Act II, Play Ellone']));
        }
        /* a Reveal pressed is being told */
        const revealed = shownNames({
            catalogue: { ...empty, items: [amy] },
            state,
            ctx: {},
            level: 'found',
            isRevealed: key => key === spoilerKey.item('amy'),
            unvisitedAreas: [],
        });
        expect(revealed).toContain('Amy');
    });
    it('SPOILERS-13: a revealed thing stops being unseen', () => {
        expect(names('left', [spoilerKey.item('hookshot')])).not.toContain('Hookshot');
    });
});

describe('revealWhen in the contract (SPOILERS-06)', () => {
    it('is taken on items, missions, chapters, steps, pins and pin rules', () => {
        expect(ItemSchema.parse({ id: 'a', label: 'A', revealWhen: MET }).revealWhen).toEqual(MET);
        expect(
            MissionSchema.parse({ id: 'm', title: 'M', group: 'main', done: MET, revealWhen: MET })
                .revealWhen,
        ).toEqual(MET);
        expect(
            WalkthroughStepSchema.parse({ id: 's', title: 'S', text: 't', revealWhen: MET })
                .revealWhen,
        ).toEqual(MET);
        expect(
            WalkthroughChapterSchema.parse({
                id: 'c',
                title: 'C',
                steps: [{ id: 'c1', title: 'C1', text: 'x' }],
                revealWhen: MET,
            }).revealWhen,
        ).toEqual(MET);
        expect(
            LandmarkSchema.parse({ id: 'p', label: 'P', world: [0, 0, 0], revealWhen: MET })
                .revealWhen,
        ).toEqual(MET);
        expect(
            PinRuleSchema.safeParse({ id: 'r', match: { at: 'x' }, revealWhen: MET }).success,
        ).toBe(true);
    });
    it('is checked for ids it names like any condition', () => {
        const cat = { ...empty, items: [{ id: 'a', label: 'A', revealWhen: { has: 'nope' } }] };
        expect(checkCatalogue(cat).join('\n')).toContain('item a.revealWhen');
    });
    it("a pin's own reveal wins, else the first matching rule's", () => {
        const rule = PinRuleSchema.parse({
            id: 'r',
            match: { labelContains: 'Chest' },
            revealWhen: UNMET,
        });
        const pin = { id: 'p', label: 'Big Chest' };
        expect(findPinRevealWhen(pin, [rule], state)).toEqual(UNMET);
        expect(findPinRevealWhen({ ...pin, revealWhen: MET }, [rule], state)).toEqual(MET);
        expect(findPinRevealWhen({ id: 'q', label: 'Door' }, [rule], state)).toBeUndefined();
    });
    it('a pin is a thing to find when it, or a rule for it, has a collected state', () => {
        const rule = PinRuleSchema.parse({ id: 'r', match: { ids: ['p'] }, collectedBy: MET });
        expect(isPinFindable({ id: 'p', label: 'P' }, [rule], state)).toBe(true);
        expect(isPinFindable({ id: 'q', label: 'Q' }, [rule], state)).toBe(false);
        expect(isPinFindable({ id: 'q', label: 'Q', collectedBy: MET }, [], state)).toBe(true);
    });
});

describe('the rest of the contract (SPOILERS-18, SPOILERS-19, SPOILERS-20)', () => {
    it('SPOILERS-18: takes revealWhen on counters, collectible sets and entries, and both layouts, and checks it', () => {
        const cat = CatalogueSchema.parse({
            ...empty,
            items: [{ id: 'piece', label: 'Piece' }],
            counters: [{ id: 'pearls', label: 'Pearls', revealWhen: MET }],
            collectibles: [
                {
                    id: 'figs',
                    title: 'Figurines',
                    noun: 'figurine',
                    revealWhen: MET,
                    entries: [{ id: 'zelda', name: 'Princess Zelda', revealWhen: { has: 'nope' } }],
                },
            ],
            inventoryLayouts: [
                {
                    kind: 'slotGrid',
                    id: 'tri',
                    title: 'Triforce',
                    columns: 4,
                    slots: ['piece'],
                    revealWhen: MET,
                },
                {
                    kind: 'counters',
                    id: 'c',
                    title: 'Quest',
                    counters: ['pearls'],
                    revealWhen: { has: 'nope' },
                },
            ],
        });
        expect(cat.counters[0]?.revealWhen).toEqual(MET);
        expect(cat.collectibles[0]?.revealWhen).toEqual(MET);
        expect(cat.inventoryLayouts.map(l => l.revealWhen)).toEqual([MET, { has: 'nope' }]);
        const problems = checkCatalogue(cat).join('\n');
        expect(problems).toContain('collectibles figs/zelda.revealWhen');
        expect(problems).toContain('layout c.revealWhen');
    });

    it("SPOILERS-45: a pin's holds line has its own reveal, its own first, else the first matching rule's", () => {
        const rule = PinRuleSchema.parse({
            id: 'r',
            match: { labelContains: 'Chest' },
            holdsRevealWhen: UNMET,
        });
        const pin = { id: 'p', label: 'Big Chest' };
        expect(findPinHoldsRevealWhen(pin, [rule], state)).toEqual(UNMET);
        expect(findPinHoldsRevealWhen({ ...pin, holdsRevealWhen: MET }, [rule], state)).toEqual(
            MET,
        );
        expect(findPinHoldsRevealWhen({ id: 'd', label: 'Door' }, [rule], state)).toBeUndefined();
        /* the holds line is not the context's reveal */
        expect(findPinContextRevealWhen(pin, [rule], state)).toBeUndefined();
        expect(
            LandmarkSchema.parse({
                id: 'p',
                label: 'P',
                world: [0, 0, 0],
                context: 'Read 600 / 1000 A.D. as the two eras.',
                holds: 'Holds Tonic.',
                holdsRevealWhen: MET,
            }),
        ).toMatchObject({ holds: 'Holds Tonic.', holdsRevealWhen: MET });
        /* a rule that only gates holds is a rule, and its condition is checked like the others */
        expect(
            PinRuleSchema.safeParse({ id: 'r', match: { at: 'x' }, holdsRevealWhen: MET }).success,
        ).toBe(true);
        const cat = {
            ...empty,
            pinRules: [{ id: 'r', match: { at: 'x' }, holdsRevealWhen: { has: 'nope' } }],
        };
        expect(checkCatalogue(cat).join('\n')).toContain('pin rule r.holdsRevealWhen');
    });

    it("SPOILERS-19: a pin's context reveal and area, its own first, else the first matching rule's", () => {
        const rule = PinRuleSchema.parse({
            id: 'r',
            match: { labelContains: 'Chest' },
            contextRevealWhen: UNMET,
            area: 'cellar',
        });
        const pin = { id: 'p', label: 'Big Chest' };
        expect(findPinContextRevealWhen(pin, [rule], state)).toEqual(UNMET);
        expect(findPinContextRevealWhen({ ...pin, contextRevealWhen: MET }, [rule], state)).toEqual(
            MET,
        );
        expect(findPinArea(pin, [rule], state)).toBe('cellar');
        expect(findPinArea({ ...pin, area: 'attic' }, [rule], state)).toBe('attic');
        expect(findPinArea({ id: 'd', label: 'Door' }, [rule], state)).toBeUndefined();
        expect(
            LandmarkSchema.parse({
                id: 'p',
                label: 'P',
                world: [0, 0, 0],
                contextRevealWhen: MET,
                area: 'x',
            }),
        ).toMatchObject({ contextRevealWhen: MET, area: 'x' });
        /* a rule that only gates context or names an area is a rule */
        expect(PinRuleSchema.safeParse({ id: 'r', match: { at: 'x' }, area: 'y' }).success).toBe(
            true,
        );
        expect(PinRuleSchema.safeParse({ id: 'r', match: { at: 'x' } }).success).toBe(false);
    });

    it("SPOILERS-20: a pin's story layer is kept, and a rule can match it, so a pack hides another layer's pins", () => {
        const lm = LandmarkSchema.parse({
            id: 'p',
            label: 'Tetra',
            world: [0, 0, 0],
            storyLayer: 'before',
        });
        expect(lm.storyLayer).toBe('before');
        const rule = PinRuleSchema.parse({
            id: 'r',
            match: { storyLayer: 'before' },
            hiddenWhen: MET,
        });
        expect(isPinHidden(lm, [rule], state)).toBe(true);
        expect(isPinHidden({ ...lm, storyLayer: 'after' }, [rule], state)).toBe(false);
        expect(isPinHidden({ id: 'q', label: 'Q' }, [rule], state)).toBe(false);
    });
});

describe('SPOILERS-27: names match across look-alike quotes', () => {
    it.each([
        ["Kokiri's Emerald", 'The Kokiri\u2019s Emerald sits in the Deku Tree'],
        ['Kokiri\u2019s Emerald', "Where is Kokiri's Emerald?"],
        ["Din's Fire", 'Din\u02BCs Fire'],
        ['"Big" Poe', '\u201CBig\u201D Poe hunting'],
    ])('%s is named in %s', (name, text) => {
        expect(namesMatcher([name])(text)).toBe(true);
    });
    it('still tells names apart', () => {
        expect(namesMatcher(["Kokiri's Emerald"])('Kokiri Emerald')).toBe(false);
    });
});

describe('SPOILERS-28: a leading article is optional in a name', () => {
    it.each([
        ['The Tower of the Gods', 'Tower of the Gods'],
        ['Tower of the Gods', 'Enter the Tower of the Gods'],
        ['the tower of the gods', 'TOWER OF THE GODS'],
        ['A Link to the Past', 'Link to the Past'],
        ['An Ice Arrow', 'Ice Arrow'],
        ['The\tTower of the Gods', 'Tower of the Gods'],
        ['The Kokiri\u2019s Emerald', "Kokiri's Emerald"],
    ])('%s is named in %s', (name, text) => {
        expect(namesMatcher([name])(text)).toBe(true);
    });
    it.each([
        ['a bare article names nothing', ['The', 'THE '], 'The tower, a bow and an arrow'],
        ['the rest keeps its word boundaries', ['A Bow'], 'Beat Bowser'],
        ['an article is a word of its own', ['Theater'], 'ater'],
        ['a one-word rest keeps its article', ['The Village'], 'Kakariko Village'],
        ['a short one-word rest keeps its article', ['The Key'], 'Key Items'],
        ['a two-letter rest keeps its article', ['The Up'], 'Look up'],
        ['only one article is optional', ['The A Team'], 'Team'],
    ])('%s', (_c, names, text) => {
        expect(namesMatcher(names)(text)).toBe(false);
    });
    it.each([
        ['The Up', 'Go the up way'],
        ['The Village', 'Back to the village'],
        ['The The', 'the the band'],
    ])('a name whose rest is one word still names itself whole: %s in %s', (name, text) => {
        expect(namesMatcher([name])(text)).toBe(true);
    });
    /* Wind Waker, 2026-12-17: the gated chapter "The Tower of the Gods" against an always-drawn
     * heading "Tower of the Gods" */
    it('spoilerProblems names a heading that gives a gated chapter away without its article', () => {
        const cat: Catalogue = {
            ...empty,
            missions: [
                MissionSchema.parse({
                    id: 'm',
                    title: 'Go',
                    group: 'main',
                    done: UNMET,
                    section: 'Tower of the Gods',
                }),
            ],
            walkthrough: {
                chapters: [
                    WalkthroughChapterSchema.parse({
                        id: 'tower',
                        title: 'The Tower of the Gods',
                        revealWhen: UNMET,
                        steps: [{ id: 's', title: 'Go', text: 'x' }],
                    }),
                ],
            },
        };
        expect(spoilerProblems(cat).join('\n')).toContain(
            'mission section Tower of the Gods: "Tower of the Gods" names chapter tower',
        );
    });
});

describe('spoilerProblems (SPOILERS-17)', () => {
    const boss = MissionSchema.parse({
        id: 'boss',
        title: 'Beat Volvagia',
        group: 'main',
        done: UNMET,
        revealWhen: UNMET,
    });
    it('names a chip and a chapter that give a gated name away', () => {
        const cat: Catalogue = {
            ...empty,
            missions: [boss],
            chips: [{ id: 'c', label: 'Beat Volvagia fast', prompt: 'How do I beat Volvagia?' }],
            walkthrough: {
                chapters: [
                    WalkthroughChapterSchema.parse({
                        id: 'ch',
                        title: 'Beat Volvagia here',
                        steps: [{ id: 's', title: 'Go', text: 'x' }],
                    }),
                ],
            },
        };
        const problems = spoilerProblems(cat);
        expect(problems).toHaveLength(3);
        expect(problems.join('\n')).toContain('chip c');
        expect(problems.join('\n')).toContain('chapter ch');
    });
    it('passes text drawn under the same reveal, and a thing naming itself', () => {
        const cat: Catalogue = {
            ...empty,
            missions: [boss],
            walkthrough: {
                chapters: [
                    WalkthroughChapterSchema.parse({
                        id: 'ch',
                        title: 'Volvagia',
                        revealWhen: UNMET,
                        steps: [{ id: 's', title: 'Beat Volvagia', text: 'x' }],
                    }),
                ],
            },
        };
        expect(spoilerProblems(cat)).toEqual([]);
    });
    /* mabelguide-gamecube 2318b9d: a section's heading is drawn whatever its quests gate */
    it("names a mission section's heading and note that give a gated name away", () => {
        const cat: Catalogue = {
            ...empty,
            missions: [{ ...boss, section: 'Megaton Hammer' }],
            missionSections: [{ section: 'Megaton Hammer', note: 'Beat Volvagia for it' }],
            items: [{ id: 'hammer', label: 'Megaton Hammer', revealWhen: UNMET }],
        };
        const problems = spoilerProblems(cat).join('\n');
        expect(problems).toContain(
            'mission section Megaton Hammer: "Megaton Hammer" names item hammer',
        );
        expect(problems).toContain(
            'mission section Megaton Hammer: "Beat Volvagia for it" names mission boss',
        );
    });
    /* mabelguide-gamecube 2318b9d: a set's title is drawn under its own reveal */
    it("passes a collectible set's title drawn under the reveal of what it names", () => {
        const cat: Catalogue = {
            ...empty,
            items: [{ id: 'pearl', label: "Din's Pearl", revealWhen: UNMET }],
            collectibles: [
                {
                    id: 'pearls',
                    title: "Din's Pearl and the rest",
                    noun: 'Pearl',
                    revealWhen: UNMET,
                },
            ],
        };
        expect(spoilerProblems(cat)).toEqual([]);
        const open = { ...cat.collectibles[0]!, revealWhen: undefined };
        expect(spoilerProblems({ ...cat, collectibles: [open] })).toHaveLength(1);
    });
    /* ITEMS-64 (#256): a set whose names are safe gates no title that names one of its rows */
    it('counts no row of a namesSafe set as gating (ITEMS-64)', () => {
        const set = {
            id: 'cups',
            title: 'Cups',
            noun: 'Cup',
            entries: [{ id: 'mushroom', name: 'Mushroom Cup', revealWhen: UNMET }],
        };
        const cat: Catalogue = {
            ...empty,
            collectibles: [set],
            missions: [
                MissionSchema.parse({
                    id: 'm',
                    title: 'Win the Mushroom Cup',
                    group: 'main',
                    done: UNMET,
                }),
            ],
        };
        expect(spoilerProblems(cat)).toHaveLength(1);
        expect(spoilerProblems({ ...cat, collectibles: [{ ...set, namesSafe: true }] })).toEqual(
            [],
        );
    });
    /* mabelguide-n64 d527f9b: a layout's title is drawn under its own reveal */
    it("passes a layout's title drawn under the reveal of what it names", () => {
        const layout = {
            kind: 'counters' as const,
            id: 'gb',
            title: 'Golden Bananas',
            counters: [],
            revealWhen: UNMET,
        };
        const cat: Catalogue = {
            ...empty,
            items: [{ id: 'gb', label: 'Golden Bananas', revealWhen: UNMET }],
            inventoryLayouts: [layout],
        };
        expect(spoilerProblems(cat)).toEqual([]);
        const open = { ...layout, revealWhen: undefined };
        expect(spoilerProblems({ ...cat, inventoryLayouts: [open] })).toHaveLength(1);
    });
    /* mabelguide-n64 d527f9b: a chip is offered only while its `when` holds, and its
     * `revealWhen` below level 3 (SPOILERS-26) */
    it.each([
        ['its when', { when: UNMET }],
        ['its revealWhen', { revealWhen: UNMET }],
    ])('passes a chip offered only under the reveal of what it names (%s)', (_, gate) => {
        const chip = { id: 'c', label: 'Beat Volvagia fast', prompt: 'How?' };
        const cat: Catalogue = { ...empty, missions: [boss], chips: [{ ...chip, ...gate }] };
        expect(spoilerProblems(cat)).toEqual([]);
        expect(spoilerProblems({ ...cat, chips: [chip] })).toHaveLength(1);
    });
    it('names nothing for a pack that gates nothing', () => {
        expect(
            spoilerProblems({ ...empty, missions: [{ ...boss, revealWhen: undefined }] }),
        ).toEqual([]);
    });
});

/* the maintainer, 2026-12-17 ("1, hide both until the pearls"): Wind Waker's "Tower of the Gods"
 * heading is drawn only once the pearls are held */
describe('SPOILERS-29: a Missions section kept back by its own reveal', () => {
    const quest = (id: string, section: string) =>
        MissionSchema.parse({ id, title: `Quest ${id}`, group: 'main', section, done: UNMET });
    const tower = (revealWhen: Condition | undefined): Catalogue => ({
        ...empty,
        missions: [quest('sword', 'Tower of the Gods'), quest('pearl', 'Pearls')],
        missionSections: [{ section: 'Tower of the Gods', note: 'Ring the bell', revealWhen }],
        walkthrough: {
            chapters: [
                WalkthroughChapterSchema.parse({
                    id: 'tower',
                    title: 'The Tower of the Gods',
                    revealWhen: UNMET,
                    steps: [{ id: 's', title: 'Go', text: 'x' }],
                }),
            ],
        },
        items: [{ id: 'bell', label: 'Ring the Bell', revealWhen: UNMET }],
    });

    type Row = [SpoilerLevel, Condition | undefined, string | undefined];
    it.each<[string, Row, boolean]>([
        ['its reveal unmet, level 1', ['found', UNMET, 'Tower of the Gods'], true],
        ['its reveal unmet, level 2', ['left', UNMET, 'Tower of the Gods'], true],
        ['its reveal not read, level 2', ['left', UNKNOWN, 'Tower of the Gods'], true],
        ['its reveal met, level 2', ['left', MET, 'Tower of the Gods'], false],
        ['its reveal unmet, level 3', ['all', UNMET, 'Tower of the Gods'], false],
        ['a section with no reveal', ['found', UNMET, 'Pearls'], false],
        ['a quest in no section', ['found', UNMET, undefined], false],
    ])('%s', (_n, [level, reveal, section], withheld) => {
        const { missionSections: sections } = tower(reveal);
        expect(isMissionSectionWithheld(level, { section, sections }, state, {})).toBe(withheld);
    });

    it("keeps the section's heading and its quests back from the chat while it is left out", () => {
        const names = (reveal: Condition, level: SpoilerLevel) =>
            unseenNames({
                catalogue: tower(reveal),
                state,
                ctx: {},
                level,
                isRevealed: () => false,
                unvisitedAreas: [],
            });
        expect(names(UNMET, 'left')).toEqual(
            expect.arrayContaining(['Tower of the Gods', 'Quest sword']),
        );
        expect(names(UNMET, 'found')).toContain('Tower of the Gods');
        /* not read is not "holds" */
        expect(names(UNKNOWN, 'left')).toContain('Tower of the Gods');
        expect(names(MET, 'left')).not.toContain('Tower of the Gods');
        expect(names(MET, 'left')).not.toContain('Quest sword');
        expect(names(UNMET, 'all')).toEqual([]);
    });

    it('spoilerProblems passes a heading, note and quest drawn under the reveal of what they name', () => {
        expect(spoilerProblems(tower(UNMET))).toEqual([]);
        const open = spoilerProblems(tower(undefined)).join('\n');
        expect(open).toContain(
            'mission section Tower of the Gods: "Tower of the Gods" names chapter tower',
        );
        expect(open).toContain(
            'mission section Tower of the Gods: "Ring the bell" names item bell',
        );
    });

    it('spoilerProblems names other always-drawn text that gives a kept-back section or its quest away', () => {
        const cat: Catalogue = {
            ...empty,
            missions: [quest('sword', 'Tower of the Gods')],
            missionSections: [{ section: 'Tower of the Gods', revealWhen: UNMET }],
            reference: [
                { id: 'towers', title: 'Tower of the Gods', entries: [] },
                { id: 'quests', title: 'Quest sword', entries: [] },
            ],
        };
        const problems = spoilerProblems(cat).join('\n');
        expect(problems).toContain('names mission section Tower of the Gods');
        expect(problems).toContain('names mission sword');
        expect(spoilerProblems({ ...cat, reference: [] })).toEqual([]);
    });

    it("draws a quest's title under its section's reveal", () => {
        const cat = tower(UNMET);
        const named = { ...cat, missions: [{ ...cat.missions[0]!, title: 'Ring the Bell' }] };
        expect(spoilerProblems(named)).toEqual([]);
        const open = { ...named, missionSections: [{ section: 'Tower of the Gods', note: 'x' }] };
        expect(spoilerProblems(open).join('\n')).toContain('mission sword: "Ring the Bell"');
    });

    it.each<[string, unknown, boolean]>([
        ['a reveal alone', [{ section: 'Tower of the Gods', revealWhen: MET }], true],
        ['a note alone', [{ section: 'Tower of the Gods', note: 'x' }], true],
        ['neither', [{ section: 'Tower of the Gods' }], false],
    ])('the contract takes %s', (_n, missionSections, ok) => {
        const missions = [quest('sword', 'Tower of the Gods')];
        expect(CatalogueSchema.safeParse({ ...empty, missions, missionSections }).success).toBe(ok);
    });

    it("checks the ids a section's reveal names", () => {
        const missions = [quest('sword', 'Tower of the Gods')];
        const missionSections = [{ section: 'Tower of the Gods', revealWhen: { has: 'nope' } }];
        expect(checkCatalogue({ ...empty, missions, missionSections }).join('\n')).toContain(
            'mission section Tower of the Gods.revealWhen',
        );
    });
});

/* the web app's chat chips and a pack's own spoiler tests ask the same question
 * (mabelguide-gamecube's spoilers.test.ts mirrored it until sdk 0.13.1) */
describe('SPOILERS-26: isChipWithheld', () => {
    it.each<[string, SpoilerLevel, Condition | undefined, boolean]>([
        ['its reveal unmet, level 1', 'found', UNMET, true],
        ['its reveal unmet, level 2', 'left', UNMET, true],
        ['its reveal not read, level 1', 'found', UNKNOWN, true],
        ['its reveal not read, level 2', 'left', UNKNOWN, true],
        ['its reveal met, level 1', 'found', MET, false],
        ['its reveal met, level 2', 'left', MET, false],
        ['its reveal unmet, level 3', 'all', UNMET, false],
        ['no reveal, level 1', 'found', undefined, false],
        ['no reveal, level 2', 'left', undefined, false],
    ])('%s', (_n, level, revealWhen, withheld) => {
        expect(isChipWithheld(level, revealWhen ? { revealWhen } : {}, state)).toBe(withheld);
    });

    it('evaluates the reveal in the context it is given', () => {
        const chip = { revealWhen: { mission: 'pearls' } };
        expect(isChipWithheld('left', chip, state)).toBe(true);
        expect(isChipWithheld('left', chip, state, { missionStatus: () => 'met' })).toBe(false);
    });
});

describe('SPOILERS-36: isFloorWithheld', () => {
    it.each<[string, SpoilerLevel, Condition | undefined, boolean]>([
        ['its reveal unmet, level 1', 'found', UNMET, true],
        ['its reveal unmet, level 2', 'left', UNMET, true],
        ['its reveal not read, level 1', 'found', UNKNOWN, true],
        ['its reveal not read, level 2', 'left', UNKNOWN, true],
        ['its reveal met, level 1', 'found', MET, false],
        ['its reveal met, level 2', 'left', MET, false],
        ['its reveal unmet, level 3', 'all', UNMET, false],
        ['no reveal, level 1', 'found', undefined, false],
        ['no reveal, level 2', 'left', undefined, false],
    ])('%s', (_n, level, revealWhen, withheld) => {
        expect(isFloorWithheld(level, revealWhen ? { revealWhen } : {}, state)).toBe(withheld);
    });

    it('takes a floor with a reveal from a pack, and one without', () => {
        const floor = {
            id: 'bonus',
            name: 'Bonus stage',
            priority: 0,
            rooms: [],
            svg: 'b.svg',
            affine: [1, 0, 0, 0, -1, 0],
            headingOffsetDeg: 0,
            headingSign: 1,
            landmarks: [1, 2, 3].map(i => ({ id: `c${i}`, label: 'C', world: [i, 0, i] })),
        };
        expect(MapLayerSchema.parse({ ...floor, revealWhen: MET }).revealWhen).toEqual(MET);
        expect(MapLayerSchema.parse(floor).revealWhen).toBeUndefined();
    });
});

describe('SPOILERS-38: spoilerProblems reads mission details, counter labels and section intros', () => {
    const zorblax = ItemSchema.parse({ id: 'zorblax', label: 'Zorblax', revealWhen: UNMET });
    const quest = (over: Record<string, unknown>) =>
        MissionSchema.parse({
            id: 'visit',
            title: 'Visit the keep',
            group: 'main',
            done: UNMET,
            ...over,
        });
    const problemsOf = (over: Partial<Catalogue>) =>
        spoilerProblems({ ...empty, items: [zorblax], ...over });

    it("names a mission's detail, where and needsText that give a gated name away", () => {
        const problems = problemsOf({
            missions: [
                quest({
                    detail: 'Zorblax waits inside.',
                    where: "Zorblax's keep",
                    needsText: 'Beat Zorblax first',
                }),
            ],
        }).join('\n');
        expect(problems).toContain('mission visit: "Zorblax waits inside." names item zorblax');
        expect(problems).toContain('mission visit: "Zorblax\'s keep" names item zorblax');
        expect(problems).toContain('mission visit: "Beat Zorblax first" names item zorblax');
    });

    it("passes that text under the quest's own reveal or its section's, and clean text", () => {
        const same = quest({ detail: 'Zorblax waits inside.', revealWhen: UNMET });
        expect(problemsOf({ missions: [same] })).toEqual([]);
        const inSection = quest({ detail: 'Zorblax waits inside.', section: 'Keep' });
        expect(
            problemsOf({
                missions: [inSection],
                missionSections: [{ section: 'Keep', revealWhen: UNMET }],
            }),
        ).toEqual([]);
        expect(problemsOf({ missions: [quest({ detail: 'A quiet keep.' })] })).toEqual([]);
    });

    it("names a counter's label that gives a gated name away, unless drawn under the same reveal", () => {
        const counter = { id: 'wins', label: 'Zorblax wins' };
        expect(problemsOf({ counters: [counter] }).join('\n')).toContain(
            'counter wins: "Zorblax wins" names item zorblax',
        );
        expect(problemsOf({ counters: [{ ...counter, revealWhen: UNMET }] })).toEqual([]);
        expect(problemsOf({ counters: [{ id: 'wins', label: 'Wins' }] })).toEqual([]);
        const set = { id: 'all', title: 'All', counter: 'wins', noun: 'win', revealWhen: UNMET };
        expect(problemsOf({ counters: [counter], collectibles: [set] }).join('\n')).not.toContain(
            'counter wins',
        );
    });

    it('passes a counter its counters rows gate, and names one a row leaves ungated', () => {
        const counter = { id: 'wins', label: 'Zorblax wins' };
        const row = (id: string, revealWhen?: Condition) => ({
            kind: 'counters' as const,
            id,
            title: id,
            counters: ['wins'],
            revealWhen,
        });
        const gated = problemsOf({ counters: [counter], inventoryLayouts: [row('a', UNMET)] });
        expect(gated).toEqual([]);
        const both = [row('a', UNMET), row('b', UNMET)];
        expect(problemsOf({ counters: [counter], inventoryLayouts: both })).toEqual([]);
        const oneOpen = [row('a', UNMET), row('b')];
        expect(problemsOf({ counters: [counter], inventoryLayouts: oneOpen }).join('\n')).toContain(
            'counter wins: "Zorblax wins" names item zorblax',
        );
        expect(problemsOf({ counters: [counter] }).join('\n')).toContain('counter wins');
    });

    it("names a Ref section's intro that gives a gated name away", () => {
        const section = (intro: string) => ({
            id: 'fighters',
            title: 'Fighters',
            intro,
            entries: [{ id: 'mario', title: 'Mario' }],
        });
        expect(problemsOf({ reference: [section('Unlock Zorblax first.')] }).join('\n')).toContain(
            'reference section fighters: "Unlock Zorblax first." names item zorblax',
        );
        expect(problemsOf({ reference: [section('Who fights.')] })).toEqual([]);
    });
});

describe('SPOILERS-46: reachedAreas', () => {
    const save: GameState = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'a',
        position: null,
        inventory: ['key'],
        objectives: {},
        flags: { seen: false },
        counters: {},
    };
    const locations = {
        met: { reachedWhen: { has: 'key' } },
        unmet: { reachedWhen: { flag: 'seen' } },
        unread: { reachedWhen: { flag: 'never_read' } },
        none: {},
    } satisfies Record<string, { reachedWhen?: Condition }>;

    it('lists a location whose reachedWhen is met, and none unmet, unknown or without one', () => {
        expect(reachedAreas(locations, save, {})).toEqual(['met']);
    });

    it('takes reachedWhen in a location, and refuses a malformed one', () => {
        expect(
            LocationMetaSchema.parse({ name: 'A', reachedWhen: { has: 'key' } }).reachedWhen,
        ).toEqual({ has: 'key' });
        expect(LocationMetaSchema.safeParse({ name: 'A', reachedWhen: 5 }).success).toBe(false);
    });
});
