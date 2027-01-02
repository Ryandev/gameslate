import { describe, expect, it } from 'vitest';
import type { Catalogue, CollectibleEntry } from './catalogue.js';
import { CatalogueSchema, catalogueFlagRefs, checkCatalogue } from './catalogue.js';

const valid: Catalogue = {
    items: [
        { id: 'song_lullaby', label: "Zelda's Lullaby" },
        { id: 'kokiri_emerald', label: "Kokiri's Emerald" },
    ],
    counters: [
        { id: 'skulltulas', label: 'Gold Skulltulas', max: 100 },
        { id: 'wallet_tier', label: 'Wallet', display: { '0': '99', '1': '200', '2': '500' } },
    ],
    flagSets: ['gs'],
    inventoryLayouts: [
        {
            kind: 'slotGrid',
            id: 'quest',
            title: 'Quest Status',
            columns: 3,
            slots: ['kokiri_emerald'],
        },
        { kind: 'counters', id: 'capacity', title: 'Capacity', counters: ['wallet_tier'] },
    ],
    missions: [
        {
            id: 'deku_tree',
            title: 'Inside the Deku Tree',
            group: 'main',
            done: { has: 'kokiri_emerald' },
        },
        {
            id: 'skulltula_house_10',
            title: "Adult's Wallet",
            group: 'side',
            done: { counter: 'skulltulas', gte: 10 },
            progress: { counter: 'skulltulas', target: 10 },
            availableWhen: { mission: 'deku_tree' },
        },
    ],
    collectibles: [
        {
            id: 'gs',
            title: 'Gold Skulltulas',
            noun: 'Gold Skulltula',
            counter: 'skulltulas',
            entries: [
                {
                    id: 'kf_1',
                    name: 'Bean Patch',
                    collectedBy: { bit: { set: 'gs', index: 12, mask: 1 } },
                    /* ITEMS-32: facts with words pass the blank check */
                    where: 'In the bean patch.',
                    reward: 'A token.',
                },
            ],
        },
    ],
    reference: [
        {
            id: 'songs',
            title: 'Ocarina Songs',
            entries: [
                {
                    id: 'lullaby',
                    title: "Zelda's Lullaby",
                    sequence: ['left', 'up', 'right'],
                    revealWhen: { has: 'song_lullaby' },
                },
                {
                    /* ITEMS-35, QUEST-07: facts with words and tiers rising pass the checks */
                    id: 'skulltulas',
                    title: 'Gold Skulltulas',
                    where: 'Out at night.',
                    needsText: 'A weapon.',
                    reward: [
                        { count: 10, text: 'A bigger wallet' },
                        { count: 20, text: 'Stone of Agony' },
                    ],
                },
            ],
        },
    ],
    chips: [{ id: 'next', label: 'Where next?', prompt: 'Where should I go next?' }],
    pinRules: [],
};

const guideEntry = (over: Record<string, unknown>) => ({ id: 'e', title: 'E', ...over });
const TIERS_FALL = [
    { count: 20, text: 'Stone of Agony' },
    { count: 10, text: 'A bigger wallet' },
];

describe('ITEMS-34, ITEMS-35, QUEST-07: the pack contract checks every entry’s facts', () => {
    it.each<[string, Record<string, unknown>, string]>([
        [
            'a Ref entry whose where has no words',
            { reference: [{ id: 's', title: 'S', entries: [guideEntry({ where: ' ' })] }] },
            'reference s/e: where is blank',
        ],
        [
            'a Ref entry whose needs text has no words',
            { reference: [{ id: 's', title: 'S', entries: [guideEntry({ needsText: ' ' })] }] },
            'reference s/e: needsText is blank',
        ],
        [
            'an item guide entry whose reward has no words',
            {
                items: [...valid.items, { id: 'x', label: 'X' }],
                itemGuide: [guideEntry({ item: 'x', reward: ' ' })],
            },
            'reference itemGuide/e: reward is blank',
        ],
        [
            'a Ref entry whose tiers fall',
            { reference: [{ id: 's', title: 'S', entries: [guideEntry({ reward: TIERS_FALL })] }] },
            "reference s/e: reward counts don't rise (10 after 20)",
        ],
        [
            'a checklist entry whose tiers fall',
            {
                collectibles: [
                    {
                        id: 'y',
                        title: 'Y',
                        noun: 'Y',
                        entries: [{ id: 'e', name: 'E', reward: TIERS_FALL }],
                    },
                ],
            },
            "collectibles y/e: reward counts don't rise (10 after 20)",
        ],
    ])('refuses %s', (_name, over, problem) => {
        expect(checkCatalogue({ ...valid, ...over })).toEqual([problem]);
    });

    it.each<[string, unknown]>([
        ['a tier with no count', [{ text: 'A wallet' }]],
        ['a tier at 0', [{ count: 0, text: 'A wallet' }]],
        ['a tier with no text', [{ count: 10, text: '' }]],
        ['no tiers', []],
        ['an empty sentence', ''],
    ])('refuses a reward of %s by its schema', (_name, reward) => {
        const cat = {
            ...valid,
            reference: [{ id: 's', title: 'S', entries: [guideEntry({ reward })] }],
        };
        expect(checkCatalogue(cat)).toEqual([
            expect.stringMatching(/^schema: reference\.0\.entries\.0\.reward/),
        ]);
    });
});

describe('checkCatalogue', () => {
    it('accepts a consistent catalogue', () => {
        expect(checkCatalogue(valid)).toEqual([]);
    });

    it('ITEMS-23: refuses a chain of no stages', () => {
        const cat = {
            ...valid,
            inventoryLayouts: [
                { kind: 'slotGrid', id: 'g', title: 'G', columns: 2, slots: [{ chain: [] }] },
            ],
        };
        expect(checkCatalogue(cat)).toEqual([
            expect.stringMatching(/^schema: inventoryLayouts\.0\.slots\.0/),
        ]);
    });

    it('ITEMS-23: accepts a chain of known items, beside plain slots', () => {
        const cat = {
            ...valid,
            inventoryLayouts: [
                {
                    kind: 'slotGrid',
                    id: 'g',
                    title: 'G',
                    columns: 2,
                    slots: ['song_lullaby', { chain: ['kokiri_emerald'] }],
                },
            ],
        };
        expect(checkCatalogue(cat)).toEqual([]);
    });

    /* sdk 0.4.0: the pin notes file is declared, not guessed from a collectible set */
    it.each<[string, unknown, boolean]>([
        ['a pin notes file', { file: 'notes/check-notes.json' }, true],
        ['an empty file name', { file: '' }, false],
        ['a key beside the file', { file: 'notes/n.json', key: 'x' }, false],
    ])('pinNotes: %s', (_name, pinNotes, ok) => {
        expect(CatalogueSchema.safeParse({ ...valid, pinNotes }).success).toBe(ok);
    });

    it.each([
        ['one', true],
        ['two', false],
        ['all', false],
    ])("ITEMS-19: a slot grid may be pick: 'one' (pick %s, accepted: %s)", (pick, ok) => {
        const grid = {
            kind: 'slotGrid',
            id: 'tee',
            title: 'On the tee',
            columns: 2,
            slots: ['song_lullaby'],
            pick,
        };
        expect(CatalogueSchema.safeParse({ ...valid, inventoryLayouts: [grid] }).success).toBe(ok);
    });

    /* MISSIONS-20: a section's shared sentence is declared once, for a section a mission names */
    it.each<[string, unknown, string[]]>([
        ['a note for a named section', [{ section: 'Spiritual Stones', note: 'Three.' }], []],
        [
            'a note for a section no mission names',
            [{ section: 'Medallions', note: 'Six.' }],
            ['missionSections: no mission is in section "Medallions"'],
        ],
        [
            'two notes for one section',
            [
                { section: 'Spiritual Stones', note: 'Three.' },
                { section: 'Spiritual Stones', note: 'Again.' },
            ],
            ['missionSections: section "Spiritual Stones" is listed twice'],
        ],
        [
            'an empty note',
            [{ section: 'Spiritual Stones', note: '' }],
            ['schema: missionSections.0.note: String must contain at least 1 character(s)'],
        ],
    ])('MISSIONS-20: missionSections, %s', (_name, missionSections, problems) => {
        const missions = valid.missions.map(m =>
            m.id === 'deku_tree' ? { ...m, section: 'Spiritual Stones' } : m,
        );
        expect(checkCatalogue({ ...valid, missions, missionSections })).toEqual(problems);
    });

    /* MISSIONS-23: a mission's facts are checked as an entry's are, and its place is given once */
    it.each<[string, Record<string, unknown>, string[]]>([
        [
            'where, needs and tiers',
            {
                where: 'The inn.',
                needsText: 'A key.',
                reward: [
                    { count: 1, text: 'A' },
                    { count: 2, text: 'B' },
                ],
            },
            [],
        ],
        ['the older location alone', { location: 'The inn.' }, []],
        ['a blank where', { where: ' ' }, ['mission deku_tree: where is blank']],
        ['a blank needs text', { needsText: ' ' }, ['mission deku_tree: needsText is blank']],
        [
            'tiers that fall',
            { reward: TIERS_FALL },
            ["mission deku_tree: reward counts don't rise (10 after 20)"],
        ],
        [
            'both where and location',
            { where: 'The inn.', location: 'The inn.' },
            ["mission deku_tree: gives both where and location (location is where's older name)"],
        ],
    ])('MISSIONS-23: a mission with %s', (_name, facts, problems) => {
        const missions = valid.missions.map(m => (m.id === 'deku_tree' ? { ...m, ...facts } : m));
        expect(checkCatalogue({ ...valid, missions })).toEqual(problems);
    });

    it('allows any variant name when the pack declares no variants', () => {
        const cat = {
            ...valid,
            missions: [{ id: 'm', title: 'M', group: 'main', done: { variant: 'anything' } }],
        };
        expect(checkCatalogue(cat)).toEqual([]);
    });

    it("reports an item count that isn't a counter", () => {
        const cat = {
            ...valid,
            items: [...valid.items, { id: 'potion', label: 'Potion', count: 'potions' }],
        };
        expect(checkCatalogue(cat)).toEqual(['item potion.count: unknown counter "potions"']);
        expect(
            checkCatalogue({
                ...cat,
                counters: [...valid.counters, { id: 'potions', label: 'Potions' }],
            }),
        ).toEqual([]);
    });

    it.each([
        ['playtime', true],
        ['duration', true],
        /* what an older sdk says of a format it doesn't know: the file is refused, as for any other */
        ['playtimes', false],
    ])("ITEMS-99: a counter's format %s is accepted: %s", (format, ok) => {
        const counters = [...valid.counters, { id: 'played', label: 'Play Time', format }];
        expect(CatalogueSchema.safeParse({ ...valid, counters }).success).toBe(ok);
    });

    it.each([
        [
            'a collectible set totalled by an unknown counter',
            { collectibles: [{ id: 'x', title: 'X', noun: 'X', counter: 'nope', entries: [] }] },
            'collectibles x.counter: unknown counter "nope"',
        ],
        [
            'a counter whose max is an unknown counter',
            { counters: [...valid.counters, { id: 'hp', label: 'HP', max: 'nope' }] },
            'counter hp.max: unknown counter "nope"',
        ],
        [
            'ITEMS-37: decimals on a counter that is no percent',
            { counters: [...valid.counters, { id: 'hp', label: 'HP', decimals: 1 }] },
            'counter hp: decimals apply only to a percent',
        ],
        [
            'a counter row cell showing an unknown counter',
            { counterRow: [{ kind: 'count', counter: 'nope' }] },
            'counter row: unknown counter "nope"',
        ],
        [
            'a counter row cell held by an unknown item',
            { counterRow: [{ kind: 'held', id: 'k', label: 'K', held: { has: 'nope' } }] },
            'counter row k: unknown item "nope"',
        ],
        [
            'a counter row showing a counter twice',
            {
                counterRow: [
                    { kind: 'count', counter: 'skulltulas' },
                    { kind: 'count', counter: 'skulltulas', label: 'GS' },
                ],
            },
            'duplicate counter row cell id "skulltulas"',
        ],
    ])('reports %s', (_, over, problem) => {
        expect(checkCatalogue({ ...valid, ...over })).toEqual([problem]);
    });

    it.each([
        ['without cardSentences', {}, []],
        ['with cardSentences', { cardSentences: 2 }, []],
        ['with a glyph the web draws', { icon: 'door' }, []],
        ['with a glyph no one draws', { icon: 'flag' }, ['pinCategories.0.icon']],
        ['with a done word', { doneWord: 'Collected' }, []],
        ['MAP-62: with stillAPlace (a done pin stays a place)', { stillAPlace: true }, []],
        [
            'MAP-62: with a stillAPlace that is not a boolean',
            { stillAPlace: 'yes' },
            ['pinCategories.0.stillAPlace'],
        ],
        ['with the done word Found (a place the player finds)', { doneWord: 'Found' }, []],
        ['with the done word Beaten (MAP-103, a boss)', { doneWord: 'Beaten' }, []],
        [
            'with a done word the web has no word for',
            { doneWord: 'Smashed' },
            ['pinCategories.0.doneWord'],
        ],
        ['with zero cardSentences', { cardSentences: 0 }, ['pinCategories.0.cardSentences']],
        [
            'with fractional cardSentences',
            { cardSentences: 1.5 },
            ['pinCategories.0.cardSentences'],
        ],
    ])('checks a pin category %s', (_, over, paths) => {
        const category = { id: 'secrets', label: 'Secrets', shownByDefault: false, ...over };
        const problems = checkCatalogue({ ...valid, pinCategories: [category] });
        expect(problems.map(p => /^schema: ([^:]+)/.exec(p)?.[1])).toEqual(paths);
    });

    it('reports schema problems with their path', () => {
        const problems = checkCatalogue({ ...valid, items: [{ id: 'bad id!', label: 'x' }] });
        expect(problems[0]).toMatch(/^schema: items\.0\.id/);
    });

    it.each([
        [
            "a mission's when naming an unknown item (MISSIONS-41)",
            {
                ...valid,
                missions: [
                    {
                        id: 'm',
                        title: 'M',
                        group: 'main',
                        done: { flag: 'f' },
                        when: { has: 'nope' },
                    },
                ],
            },
            'mission m.when: unknown item "nope"',
        ],
        [
            'condition referencing an unknown item',
            { ...valid, missions: [{ id: 'm', title: 'M', group: 'main', done: { has: 'nope' } }] },
            'mission m.done: unknown item "nope"',
        ],
        [
            'bit condition on an undeclared flag set',
            {
                ...valid,
                collectibles: [
                    {
                        id: 'x',
                        title: 'X',
                        noun: 'X',
                        entries: [
                            {
                                id: 'a',
                                name: 'A',
                                collectedBy: { bit: { set: 'chests', index: 0, mask: 1 } },
                            },
                        ],
                    },
                ],
            },
            'collectibles x/a: undeclared flag set "chests"',
        ],
        [
            'byte condition on an undeclared flag set',
            {
                ...valid,
                collectibles: [
                    {
                        id: 'x',
                        title: 'X',
                        noun: 'X',
                        entries: [
                            {
                                id: 'a',
                                name: 'A',
                                collectedBy: { byte: { set: 'chests', index: 0, eq: 1 } },
                            },
                        ],
                    },
                ],
            },
            'collectibles x/a: undeclared flag set "chests"',
        ],
        [
            'layout slot that is not an item',
            {
                ...valid,
                inventoryLayouts: [
                    { kind: 'slotGrid', id: 'g', title: 'G', columns: 2, slots: ['ghost'] },
                ],
            },
            'layout g: unknown item "ghost"',
        ],
        [
            'conditional layout slot that is not an item',
            {
                ...valid,
                inventoryLayouts: [
                    {
                        kind: 'slotGrid',
                        id: 'g',
                        title: 'G',
                        columns: 2,
                        slots: [{ id: 'ghost', when: { at: 'greece' } }],
                    },
                ],
            },
            'layout g: unknown item "ghost"',
        ],
        [
            'layout slot whose when references an unknown item',
            {
                ...valid,
                inventoryLayouts: [
                    {
                        kind: 'slotGrid',
                        id: 'g',
                        title: 'G',
                        columns: 2,
                        slots: ['song_lullaby', { id: 'kokiri_emerald', when: { has: 'nope' } }],
                    },
                ],
            },
            'layout g slot kokiri_emerald.when: unknown item "nope"',
        ],
        [
            'slot grid naming one item in two slots',
            {
                ...valid,
                inventoryLayouts: [
                    {
                        kind: 'slotGrid',
                        id: 'g',
                        title: 'G',
                        columns: 2,
                        slots: [
                            { id: 'kokiri_emerald', when: { at: 'greece' } },
                            { id: 'kokiri_emerald', when: { at: 'java' } },
                        ],
                    },
                ],
            },
            'layout g: duplicate slot "kokiri_emerald"',
        ],
        [
            'ITEMS-23: a chain naming an unknown item',
            {
                ...valid,
                inventoryLayouts: [
                    {
                        kind: 'slotGrid',
                        id: 'g',
                        title: 'G',
                        columns: 2,
                        slots: [{ chain: ['song_lullaby', 'ghost'] }],
                    },
                ],
            },
            'layout g: unknown item "ghost"',
        ],
        [
            'ITEMS-23: a chain stage also in another slot',
            {
                ...valid,
                inventoryLayouts: [
                    {
                        kind: 'slotGrid',
                        id: 'g',
                        title: 'G',
                        columns: 2,
                        slots: ['kokiri_emerald', { chain: ['song_lullaby', 'kokiri_emerald'] }],
                    },
                ],
            },
            'layout g: duplicate slot "kokiri_emerald"',
        ],
        [
            'ITEMS-23: a stage twice in one chain',
            {
                ...valid,
                inventoryLayouts: [
                    {
                        kind: 'slotGrid',
                        id: 'g',
                        title: 'G',
                        columns: 2,
                        slots: [{ chain: ['song_lullaby', 'kokiri_emerald', 'song_lullaby'] }],
                    },
                ],
            },
            'layout g: duplicate slot "song_lullaby"',
        ],
        [
            'progress on an unknown counter',
            {
                ...valid,
                missions: [
                    {
                        id: 'm',
                        title: 'M',
                        group: 'side',
                        done: { has: 'song_lullaby' },
                        progress: { counter: 'nope', target: 3 },
                    },
                ],
            },
            'mission m.progress: unknown counter "nope"',
        ],
        [
            'duplicate ids',
            { ...valid, items: [...valid.items, { id: 'song_lullaby', label: 'again' }] },
            'duplicate item id "song_lullaby"',
        ],
        [
            'collectible set with no entries and no local source',
            { ...valid, collectibles: [{ id: 'y', title: 'Y', noun: 'Y' }] },
            'collectibles y: needs entries or a localSource',
        ],
        [
            'ITEMS-27: a checklist entry needing an unknown item',
            {
                ...valid,
                collectibles: [
                    {
                        id: 'y',
                        title: 'Y',
                        noun: 'Y',
                        entries: [{ id: 'e', name: 'E', needItems: ['nope'] }],
                    },
                ],
            },
            'collectibles y/e: needItems: unknown item "nope"',
        ],
        [
            'ITEMS-32: a checklist entry whose where has no words',
            {
                ...valid,
                collectibles: [
                    {
                        id: 'y',
                        title: 'Y',
                        noun: 'Y',
                        entries: [{ id: 'e', name: 'E', where: '  ' }],
                    },
                ],
            },
            'collectibles y/e: where is blank',
        ],
        [
            'ITEMS-32: a checklist entry whose reward has no words',
            {
                ...valid,
                collectibles: [
                    {
                        id: 'y',
                        title: 'Y',
                        noun: 'Y',
                        entries: [{ id: 'e', name: 'E', reward: '  ' }],
                    },
                ],
            },
            'collectibles y/e: reward is blank',
        ],
        [
            'failed condition referencing an unknown item',
            {
                ...valid,
                missions: [
                    {
                        id: 'm',
                        title: 'M',
                        group: 'main',
                        done: { has: 'song_lullaby' },
                        failed: { has: 'nope' },
                    },
                ],
            },
            'mission m.failed: unknown item "nope"',
        ],
        [
            'mission dependency on an unknown mission',
            {
                ...valid,
                missions: [{ id: 'm', title: 'M', group: 'main', done: { mission: 'ghost' } }],
            },
            'mission m.done: unknown mission "ghost"',
        ],
        [
            'variant condition naming a variant the pack does not declare',
            {
                ...valid,
                variants: [{ id: 'vanilla', label: 'Vanilla' }],
                missions: [{ id: 'm', title: 'M', group: 'main', done: { variant: 'rando' } }],
            },
            'mission m.done: undeclared variant "rando"',
        ],
        [
            'duplicate variant ids',
            {
                ...valid,
                variants: [
                    { id: 'vanilla', label: 'A' },
                    { id: 'vanilla', label: 'B' },
                ],
            },
            'duplicate variant id "vanilla"',
        ],
    ])('reports %s', (_name, cat, expected) => {
        expect(checkCatalogue(cat)).toContain(expected);
    });
});

describe('ITEMS-105: a list names the words its facts stand under, from a closed set', () => {
    const withLabels = (factLabels: unknown) => ({
        ...valid,
        collectibles: valid.collectibles.map(set => ({ ...set, factLabels })),
    });

    it.each([
        ['quest', true],
        ['thing', true],
        [undefined, true],
        ['Who can use it', false],
        ['', false],
        [3, false],
    ])('factLabels %j: accepted %s', (value, ok) => {
        expect(CatalogueSchema.safeParse(withLabels(value)).success).toBe(ok);
    });
});

describe('ITEMS-107: rows of one item', () => {
    const withRows = (entries: CollectibleEntry[]): Catalogue => ({
        ...valid,
        collectibles: [{ id: 'gs', title: 'Gold Skulltulas', noun: 'Gold Skulltula', entries }],
    });
    const row = (id: string, more: Partial<CollectibleEntry> = {}): CollectibleEntry => ({
        id,
        name: id,
        ...more,
    });
    const problems = (cat: Catalogue) => checkCatalogue(cat);

    it('accepts `item` on a row and names an unknown item', () => {
        expect(problems(withRows([row('a', { item: 'kokiri_emerald' })]))).toEqual([]);
        expect(problems(withRows([row('a', { item: 'no_such_item' })])).join()).toContain(
            'unknown item "no_such_item"',
        );
    });
    it('refuses two rows of one item that both have no `when`, by `item` or by id', () => {
        const item = 'kokiri_emerald';
        const two = withRows([row(item), row('later', { item })]);
        expect(problems(two).join()).toContain(`rows of item "${item}"`);
    });
    it('accepts two rows of one item when either has a `when`', () => {
        const item = 'kokiri_emerald';
        const two = withRows([row(item, { when: { flag: 'f' } }), row('later', { item })]);
        expect(problems(two).join()).not.toContain('rows of item');
    });
});

describe('catalogueFlagRefs', () => {
    it('finds the flags every condition site reads: missions, pins, chips', () => {
        const cat: Catalogue = {
            ...valid,
            missions: [
                {
                    id: 'm',
                    title: 'M',
                    group: 'main',
                    done: { all: [{ flag: 'mission_flag' }, { has: 'kokiri_emerald' }] },
                    availableWhen: { not: { flag: 'available_flag' } },
                },
            ],
            pinRules: [{ id: 'p', match: { kind: 'npc' }, hiddenWhen: { flag: 'pin_flag' } }],
            chips: [{ id: 'c', label: 'C', prompt: 'P', when: { any: [{ flag: 'chip_flag' }] } }],
        };
        expect([...catalogueFlagRefs(cat)].sort()).toEqual([
            'available_flag',
            'chip_flag',
            'mission_flag',
            'pin_flag',
        ]);
    });
});
