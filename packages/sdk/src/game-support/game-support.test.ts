import { describe, expect, it } from 'vitest';
import {
    checkSupportAgainstCode,
    renderSupportTable,
    spliceSupportTable,
    SUPPORT_TABLE_END,
    SUPPORT_TABLE_START,
} from './game-support.js';
import { parseGameSupportReadme } from './game-support-schema.js';
import { checkLimitationsSection } from './limitations.js';
import type { SupportCodeContext } from './game-support.js';
import type { GameSupport } from './game-support-schema.js';
import type { PinRule } from '../catalogue/pin-categories-schema.js';
import type { GamePack } from '../pack/pack.js';
import type { GameManifest, MapLandmark as Landmark } from '../registry-schema.js';

const SAMPLE_README = `---
gameId: sample-game
title: Sample Game
builds:
  - id: N64E.0
    label: US ROM
    verification: live_route
map:
  status: done
  assetSource: local_rom
  geometry: vector_surfaces
  layers: per_room
  controls:
    panZoom: true
    rotate2d: true
    tilt3d: false
  player:
    position: true
    heading: true
    roomOrFloor: true
  actors:
    enemies: dots
    npcs: dots
    rivalsOrPlayers: none
  pins:
    exits: true
    collectiblesOrItems: false
    objectives: false
    pointsOfInterest: false
    autoHideCollected: false
    customNotes: true
    wayfinding: false
panels:
  vitals: [hp, gold]
  inventory:
    items: full
    equipment: true
    counters: true
    icons: none
  missions:
    main: true
    side: false
    collectibles: false
  reference: [guide]
  timelines: false
  ai:
    stateFacts: true
    chips: true
    curatedHints: false
    wayfindNudges: false
---

# Sample Game

## Builds & Asset Extraction

US ROM.

## Map

Room floorplans.

## Vitals, Inventory, Missions & Reference

HP and gold.

## Limitations

- **Not supported:** nothing known beyond the builds listed above.

## Verification

- Verified live: a bullet past Limitations is not one of its bullets.
`;

const SAMPLE_PACK: GamePack = {
    id: 'sample-game',
    title: 'Sample Game',
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [{ id: 'sword', label: 'Sword', category: 'weapon' }],
        counters: [{ id: 'hp', label: 'HP' }],
        flagSets: [],
        inventoryLayouts: [],
        missions: [{ id: 'm1', title: 'Main', group: 'main', done: { flag: 'done' }, steps: [] }],
        collectibles: [],
        reference: [{ id: 'guide', title: 'Guide', entries: [] }],
        chips: [{ id: 'c1', label: 'Where?', prompt: 'Where do I go from here?' }],
        pinRules: [],
    },
};

describe('the collectibles panel against lists a player can open (ITEMS-104)', () => {
    it('ITEMS-104: a record that says collectibles: true with only lists nobody can open is refused, naming how many can be opened', () => {
        const pack: GamePack = {
            ...SAMPLE_PACK,
            catalogue: {
                ...SAMPLE_PACK.catalogue,
                collectibles: [
                    {
                        id: 'shards',
                        title: 'Shards',
                        noun: 'shard',
                        entries: [{ id: 'a', name: 'A' }],
                    },
                ],
            },
        };
        const { support } = parseGameSupportReadme(
            SAMPLE_README.replace('    collectibles: false', '    collectibles: true'),
        );
        const problems = checkSupportAgainstCode(support, {
            pack,
            sources: [],
            hasAssetExtractor: false,
        }).filter(p => p.startsWith('panels.missions.collectibles'));
        expect(problems).toEqual([expect.stringContaining('1 lists, 0 that a player can open')]);
    });
});

describe("Ref's sections include the actor-notes section (QUEST-09)", () => {
    const withActors: GamePack = {
        ...SAMPLE_PACK,
        catalogue: {
            ...SAMPLE_PACK.catalogue,
            actorNotes: {
                file: 'notes/actors.json',
                reference: { id: 'enemies', title: 'Enemies' },
            },
        },
    };
    const refProblems = (readmeRef: string, pack: GamePack): string[] => {
        const { support } = parseGameSupportReadme(
            SAMPLE_README.replace('  reference: [guide]', `  reference: [${readmeRef}]`),
        );
        return checkSupportAgainstCode(support, {
            pack,
            sources: [],
            hasAssetExtractor: false,
        }).filter(p => p.startsWith('panels.reference'));
    };

    it('counts it after the catalogue sections, as Ref draws it', () => {
        expect(refProblems('guide, enemies', withActors)).toEqual([]);
    });

    it('still refuses a README that leaves it out, or a section the pack lacks', () => {
        expect(refProblems('guide', withActors)).toHaveLength(1);
        expect(refProblems('guide, enemies', SAMPLE_PACK)).toHaveLength(1);
    });
});

const withLimitations = (section: string): string =>
    SAMPLE_README.replace(
        /## Limitations\n[\s\S]*?\n## Verification/,
        `## Limitations\n\n${section}\n\n## Verification`,
    );

const LABELS = '**Not tracked:**, **Not shown:**, **Can be wrong:**, **Not supported:**';

describe('game-support', () => {
    /* 2026-12-06: the maintainer asked for a player-facing Limitations section with a fixed shape */
    it.each([
        {
            rule: 'a missing section is reported once, without a shape problem',
            readme: SAMPLE_README.replace('## Limitations', '## Known Gaps'),
            expected: ['missing required section "## Limitations"'],
        },
        {
            rule: 'a section with no bullets',
            readme: withLimitations('None.'),
            expected: [`section "## Limitations" has no bullets: start each with ${LABELS}`],
        },
        {
            rule: 'a top-level bullet with no known label',
            readme: withLimitations('- **Not tracked:** red coins.\n- **Missing:** the JP build.'),
            expected: [
                `"## Limitations" bullet 2 doesn't start with ${LABELS}: "**Missing:** the JP build."`,
            ],
        },
        {
            rule: 'labels out of order',
            readme: withLimitations(
                '- **Not tracked:** red coins.\n- **Not supported:** the JP build.\n- **Not shown:** blue coins.',
            ),
            expected: [
                `"## Limitations" bullet 3 (**Not shown:**) comes after **Not supported:**: keep the labels in the order ${LABELS}`,
            ],
        },
        {
            rule: 'nested bullets, continuation lines and repeated labels are free',
            readme: withLimitations(
                [
                    '- **Not tracked:** 36 of the 111 1-up pins:',
                    '    - the hidden 1-ups',
                    '    - the pole 1-ups (no mark)',
                    '- **Not tracked:** cannons read unknown',
                    '  before a save file is chosen.',
                    '- **Can be wrong:** a 1-up box reads collected once opened.',
                    '- **Not supported:** the JP build.',
                ].join('\n'),
            ),
            expected: [],
        },
        {
            rule: 'a bullet indented 1 to 3 spaces is still top level',
            readme: withLimitations('- **Not tracked:** red coins.\n - **Missing:** the JP build.'),
            expected: [
                `"## Limitations" bullet 2 doesn't start with ${LABELS}: "**Missing:** the JP build."`,
            ],
        },
        {
            rule: "an item indented as far as its parent's text is nested (2 under -, 3 under 1.)",
            readme: withLimitations(
                [
                    '- **Not tracked:** 36 of the 111 1-up pins:',
                    '  - the hidden 1-ups',
                    '1. **Not shown:** blue coins:',
                    '   2. the ones in boxes',
                    '- **Not supported:** the JP build.',
                ].join('\n'),
            ),
            expected: [],
        },
        {
            rule: 'a list that starts again after a paragraph is top level',
            readme: withLimitations(
                '- **Not tracked:** red coins.\n\nSome prose.\n\n  - **Bad:** b',
            ),
            expected: [`"## Limitations" bullet 2 doesn't start with ${LABELS}: "**Bad:** b"`],
        },
        {
            rule: 'a numbered item is a bullet too',
            readme: withLimitations('1. **Bad:** a\n- **Not tracked:** red coins.'),
            expected: [`"## Limitations" bullet 1 doesn't start with ${LABELS}: "**Bad:** a"`],
        },
        {
            rule: 'a label with nothing after it',
            readme: withLimitations('- **Not tracked:**'),
            expected: [`"## Limitations" bullet 1 (**Not tracked:**) says nothing after its label`],
        },
        {
            rule: 'a heading or bullet inside a code fence neither ends the section nor counts',
            readme: withLimitations(
                '- **Not tracked:** red coins.\n```\n## not a heading\n- not a bullet\n```\n- **Bad:** b',
            ),
            expected: [`"## Limitations" bullet 2 doesn't start with ${LABELS}: "**Bad:** b"`],
        },
        {
            rule: 'a divider is not a bullet; * and + bullets are',
            readme: withLimitations(
                '* **Not tracked:** red coins.\n\n* * *\n\n+ **Not shown:** blue coins.',
            ),
            expected: [],
        },
        {
            rule: 'prose between bullets is allowed',
            readme: withLimitations(
                'Most of the game is tracked.\n\n- **Not supported:** the JP build.',
            ),
            expected: [],
        },
        {
            rule: 'an unknown label does not reset the order',
            readme: withLimitations(
                '- **Not supported:** the JP build.\n- **Bad:** b\n- **Not tracked:** red coins.',
            ),
            expected: [
                `"## Limitations" bullet 2 doesn't start with ${LABELS}: "**Bad:** b"`,
                `"## Limitations" bullet 3 (**Not tracked:**) comes after **Not supported:**: keep the labels in the order ${LABELS}`,
            ],
        },
        {
            rule: "a bullet under the next ## heading is not the section's",
            readme: SAMPLE_README.replace(
                '## Verification\n',
                '## Verification\n\n- **Bad:** not ours\n',
            ),
            expected: [],
        },
    ])('Limitations: $rule', ({ readme, expected }) => {
        expect(parseGameSupportReadme(readme).problems).toEqual(expected);
    });

    it('checks a Limitations section that ends the README', () => {
        const problems: string[] = [];
        checkLimitationsSection(
            '# Game\n\n## Limitations\n\n- **Not tracked:** a\n- **Bad:** b\n',
            problems,
        );
        expect(problems).toEqual([
            `"## Limitations" bullet 2 doesn't start with ${LABELS}: "**Bad:** b"`,
        ]);
    });

    it('parses valid YAML frontmatter, checks section order, and agrees with matching pack & source', () => {
        const { support, problems } = parseGameSupportReadme(SAMPLE_README);
        expect(problems).toEqual([]);
        expect(support.gameId).toBe('sample-game');
        expect(
            checkSupportAgainstCode(support, {
                pack: SAMPLE_PACK,
                sources: [
                    {
                        capabilities: [
                            'location',
                            'map_2d',
                            'inventory',
                            'objectives',
                            'stats',
                            'chat_chips',
                        ],
                        supportedBuildIds: new Map([['N64E.0', { region: 'us' }]]),
                    },
                ],
                hasAssetExtractor: true,
            }),
        ).toEqual([]);
    });

    /* mabelguide-n64 shipped ten games' icons saying `icons: none` (SKIN-03 there, 2026-12-10) */
    it.each<[GameSupport['panels']['inventory']['icons'], GamePack, RegExp[]]>([
        ['none', SAMPLE_PACK, []],
        ['glyphs', SAMPLE_PACK, []],
        ['rom', SAMPLE_PACK, [/is "rom" but the pack shows none of the game's pictures/]],
        [
            'none',
            {
                ...SAMPLE_PACK,
                catalogue: {
                    ...SAMPLE_PACK.catalogue,
                    counters: [{ id: 'hp', label: 'HP', icon: 'heart' }],
                },
            },
            [/is "none" but the pack shows the game's pictures .*: say rom or extracted_hd/],
        ],
        [
            'glyphs',
            {
                ...SAMPLE_PACK,
                catalogue: {
                    ...SAMPLE_PACK.catalogue,
                    items: [{ id: 'sword', label: 'Sword', icon: 'sword' }],
                },
            },
            [/is "glyphs" but the pack shows the game's pictures/],
        ],
        ['rom', { ...SAMPLE_PACK, theme: { tabIcons: { map: 'map_icon' } } }, []],
        ['extracted_hd', { ...SAMPLE_PACK, theme: { logo: 'game_logo' } }, []],
        [
            'rom',
            {
                ...SAMPLE_PACK,
                catalogue: {
                    ...SAMPLE_PACK.catalogue,
                    pinRules: [{ id: 'chests', match: { kind: 'poi' }, icon: 'chest' }],
                },
            },
            [],
        ],
        [
            'extracted_hd',
            {
                ...SAMPLE_PACK,
                catalogue: {
                    ...SAMPLE_PACK.catalogue,
                    counterRow: [
                        { kind: 'held', id: 'bk', label: 'Boss Key', held: { flag: 'bk' } },
                    ],
                },
            },
            [/is "extracted_hd" but the pack shows none of the game's pictures/],
        ],
    ])('icons: %s agrees with what the pack shows (case %#)', (icons, pack, expected) => {
        const { support } = parseGameSupportReadme(SAMPLE_README);
        const drift = checkSupportAgainstCode(
            {
                ...support,
                panels: { ...support.panels, inventory: { ...support.panels.inventory, icons } },
            },
            {
                pack,
                sources: [
                    {
                        capabilities: [
                            'location',
                            'map_2d',
                            'inventory',
                            'objectives',
                            'stats',
                            'chat_chips',
                        ],
                        supportedBuildIds: new Map([['N64E.0', { region: 'us' }]]),
                    },
                ],
                hasAssetExtractor: true,
            },
        );
        expect(drift).toHaveLength(expected.length);
        expected.forEach((pattern, i) => expect(drift[i]).toMatch(pattern));
    });

    it('flags missing headings and drift between README frontmatter and code', () => {
        const { support, problems } = parseGameSupportReadme(
            SAMPLE_README.replace('## Limitations', '## Oops'),
        );
        expect(problems).toEqual(['missing required section "## Limitations"']);
        const drift = checkSupportAgainstCode(
            {
                ...support,
                map: { ...support.map, controls: { ...support.map.controls, tilt3d: true } },
            },
            {
                pack: SAMPLE_PACK,
                sources: [
                    {
                        capabilities: ['location'],
                        supportedBuildIds: new Map([['OTHER.1', { region: 'jp' }]]),
                    },
                ],
                hasAssetExtractor: false,
            },
        );
        expect(drift).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/OTHER\.1.*missing/),
                expect.stringMatching(/N64E\.0.*not in supportedBuildIds/),
                expect.stringMatching(/no source declares map_2d/),
                expect.stringMatching(/no asset extractor/),
                expect.stringMatching(/tilt3d/),
            ]),
        );
    });

    it('SUPPORT-40: panels.missions.main stays refused for a pack with a walkthrough but no main missions or objectives', () => {
        const { support } = parseGameSupportReadme(SAMPLE_README);
        const walkthrough = {
            chapters: [{ id: 'c', title: 'C', steps: [{ id: 's', title: 'S', text: 'T' }] }],
        };
        const catalogue = { ...SAMPLE_PACK.catalogue, missions: [], walkthrough };
        const drift = checkSupportAgainstCode(
            {
                ...support,
                panels: { ...support.panels, missions: { ...support.panels.missions, main: true } },
            },
            {
                pack: { ...SAMPLE_PACK, catalogue },
                sources: [{ capabilities: ['location'], supportedBuildIds: new Map() }],
                hasAssetExtractor: false,
            },
        );
        expect(drift).toEqual(
            expect.arrayContaining([expect.stringMatching(/panels.missions.main is true/)]),
        );
    });

    describe('SUPPORT-39: panels.missions.main from a support.json record', () => {
        const { support } = parseGameSupportReadme(SAMPLE_README);
        const walkthrough = {
            chapters: [{ id: 'c', title: 'C', steps: [{ id: 's', title: 'S', text: 'T' }] }],
        };
        const withMain = {
            ...support,
            panels: { ...support.panels, missions: { ...support.panels.missions, main: true } },
        };
        const ctx = (capabilities: string[], catalogue: object): SupportCodeContext => ({
            pack: { ...SAMPLE_PACK, catalogue: { ...SAMPLE_PACK.catalogue, ...catalogue } },
            sources: [
                { capabilities: ['location', ...capabilities], supportedBuildIds: new Map() },
            ] as SupportCodeContext['sources'],
            hasAssetExtractor: false,
        });
        const mainProblems = (code: SupportCodeContext, record: boolean) =>
            checkSupportAgainstCode(withMain, code, { record }).filter(p =>
                /panels.missions.main/.test(p),
            );

        it('a partial there (main: true) stands on a walkthrough alone', () => {
            const code = ctx([], { missions: [], walkthrough });
            expect(mainProblems(code, true)).toEqual([]);
            expect(mainProblems(code, false)).toHaveLength(1);
        });

        it('a partial there stands on objectives alone', () => {
            const code = ctx(['objectives'], { missions: [] });
            expect(mainProblems(code, true)).toEqual([]);
        });

        it('is still refused where there is neither', () => {
            expect(mainProblems(ctx([], { missions: [] }), true)).toHaveLength(1);
        });
    });

    /* 2026-12-05: Castlevania LoD shipped a position with no drawing as "partial", which took it
     * off the list of games owed a map */
    it('refuses a partial or done map that draws nothing', () => {
        const { support } = parseGameSupportReadme(SAMPLE_README);
        const ctx: SupportCodeContext = {
            pack: SAMPLE_PACK,
            sources: [
                {
                    capabilities: ['location', 'map_2d'],
                    supportedBuildIds: new Map([['N64E.0', { region: 'us' }]]),
                },
            ],
            hasAssetExtractor: true,
        };
        for (const status of ['partial', 'done'] as const) {
            const drift = checkSupportAgainstCode(
                { ...support, map: { ...support.map, status, geometry: 'none' } },
                ctx,
            );
            expect(drift).toContainEqual(
                expect.stringMatching(/geometry is "none": nothing is drawn/),
            );
        }
        const open = checkSupportAgainstCode(
            { ...support, map: { ...support.map, status: 'open', geometry: 'none' } },
            { ...ctx, sources: [{ ...ctx.sources[0]!, capabilities: ['location'] }] },
        );
        expect(open).not.toContainEqual(expect.stringMatching(/nothing is drawn/));
        /* a puzzle game's panel is its own drawing, with no level geometry (Dr. Mario 64) */
        const puzzle = checkSupportAgainstCode(
            { ...support, map: { ...support.map, status: 'puzzle_panel', geometry: 'none' } },
            { ...ctx, sources: [{ ...ctx.sources[0]!, capabilities: ['location'] }] },
        );
        expect(puzzle).not.toContainEqual(expect.stringMatching(/nothing is drawn/));
    });

    /* 2026-12-06: no flag covered plain poi pins, so Smash 64, Mario Party 3 and Body Harvest
     * each bent a different one (all false, collectiblesOrItems, objectives) */
    it.each([
        ['accepts pointsOfInterest true', 'pointsOfInterest: true', true],
        ['accepts pointsOfInterest false', 'pointsOfInterest: false', true],
        ['refuses a missing pointsOfInterest', '', false],
        ['refuses a non-boolean pointsOfInterest', 'pointsOfInterest: maybe', false],
    ])('%s', (_name, line, ok) => {
        const readme = SAMPLE_README.replace('pointsOfInterest: false', line);
        if (ok) {
            expect(parseGameSupportReadme(readme).support.map.pins.pointsOfInterest).toBe(
                line.endsWith('true'),
            );
        } else {
            expect(() => parseGameSupportReadme(readme)).toThrow(/map\.pins\.pointsOfInterest/);
        }
    });

    describe('pointsOfInterest against the registry', () => {
        const pin = (extra: Partial<Landmark>): Landmark => ({
            id: 'bank',
            label: 'Koopa Bank',
            world: [0, 0, 0],
            kind: 'poi',
            ...extra,
        });
        const layer = (id: string, landmarks: Landmark[]) => ({
            id,
            name: id,
            priority: 0,
            rooms: [],
            svg: 'games/sample-game/maps/a.svg',
            affine: [1, 0, 0, 0, 1, 0] as [number, number, number, number, number, number],
            headingOffsetDeg: 0,
            headingSign: 1 as const,
            landmarks,
        });
        const board = (...layers: ReturnType<typeof layer>[]): GameManifest['locations'] => ({
            board: { name: 'Board', map: { viewBox: [10, 10], hysteresisMs: 500, layers } },
        });
        const locations = (...landmarks: Landmark[]) => board(layer('l', landmarks));
        const collected = { flag: 'got' };
        const problemsFor = (
            pointsOfInterest: boolean,
            registryLocations: GameManifest['locations'] | undefined,
            pinRules: PinRule[] = [],
        ) => {
            const { support } = parseGameSupportReadme(SAMPLE_README);
            return checkSupportAgainstCode(
                {
                    ...support,
                    map: { ...support.map, pins: { ...support.map.pins, pointsOfInterest } },
                },
                {
                    pack: { ...SAMPLE_PACK, catalogue: { ...SAMPLE_PACK.catalogue, pinRules } },
                    sources: [
                        {
                            capabilities: ['location', 'map_2d', 'objectives'],
                            supportedBuildIds: new Map([['N64E.0', { region: 'us' }]]),
                        },
                    ],
                    hasAssetExtractor: true,
                    ...(registryLocations && { registryLocations }),
                },
            ).filter(p => p.includes('pointsOfInterest'));
        };

        const rule = (match: PinRule['match'], collects = true): PinRule => ({
            id: 'r',
            match,
            ...(collects && { collectedBy: collected }),
        });
        const hubAndTwoLayers = (): GameManifest['locations'] => ({
            hub: { name: 'Hub' },
            ...board(layer('l1', [pin({ kind: 'objective' })]), layer('l2', [pin({})])),
        });
        it.each([
            ['a poi pin and false', () => problemsFor(false, locations(pin({}))), 1],
            ['a poi pin and true', () => problemsFor(true, locations(pin({}))), 0],
            [
                'a poi pin with collectedBy and false',
                () => problemsFor(false, locations(pin({ collectedBy: collected }))),
                0,
            ],
            [
                'a poi pin waiting on an objective, and false',
                () => problemsFor(false, locations(pin({ requiresObjective: 'o' }))),
                0,
            ],
            [
                'a poi pin a pack rule collects, and false',
                () =>
                    problemsFor(false, locations(pin({})), [rule({ at: 'board', ids: ['bank'] })]),
                0,
            ],
            [
                'a poi pin a rule for another location collects, and false',
                () =>
                    problemsFor(false, locations(pin({})), [
                        rule({ at: 'elsewhere', ids: ['bank'] }),
                    ]),
                1,
            ],
            [
                'a poi pin a rule matches with no collectedBy (icon only), and false',
                () => problemsFor(false, locations(pin({})), [rule({ ids: ['bank'] }, false)]),
                1,
            ],
            [
                'an objective pin and false',
                () => problemsFor(false, locations(pin({ kind: 'objective' }))),
                0,
            ],
            [
                'a kind-less pin and false',
                () => problemsFor(false, locations(pin({ kind: undefined }))),
                1,
            ],
            [
                /* the app's collected check matches rules on the effective kind */
                "a kind-less pin with a kind: 'poi' rule, and false",
                () =>
                    problemsFor(false, locations(pin({ kind: undefined })), [
                        rule({ kind: 'poi' }),
                    ]),
                0,
            ],
            [
                'a kind-less ref_ calibration pin and false',
                () => problemsFor(false, locations(pin({ id: 'ref_a', kind: undefined }))),
                0,
            ],
            [
                'a kind-less spoilerFree pin (an entry) and false',
                () => problemsFor(false, locations(pin({ kind: undefined, spoilerFree: true }))),
                0,
            ],
            [
                'a kind-less pin waiting on an objective, and false',
                () =>
                    problemsFor(false, locations(pin({ kind: undefined, requiresObjective: 'o' }))),
                0,
            ],
            ['no registry and false', () => problemsFor(false, undefined), 0],
        ])('%s', (_name, check, count) => {
            const problems = check();
            expect(problems).toHaveLength(count);
            if (count) {
                expect(problems[0]).toMatch(
                    /has 1 poi pin with .* \(first: "Koopa Bank" \(bank\) in board\/l\)/,
                );
            }
        });

        it('looks past a location with no map and a layer with none, to the second layer', () => {
            const problems = problemsFor(false, hubAndTwoLayers());
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(/has 1 poi pin .*in board\/l2\)/);
        });

        it('counts every poi pin and names the first', () => {
            const problems = problemsFor(
                false,
                locations(pin({}), pin({ id: 'shop', label: 'Shop' })),
            );
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(/has 2 poi pins .*\(first: "Koopa Bank" \(bank\)/);
        });
    });

    it('names points of interest in the pins cell only when the flag is set', () => {
        const { support } = parseGameSupportReadme(SAMPLE_README);
        const row = (pointsOfInterest: boolean) =>
            renderSupportTable([
                {
                    support: {
                        ...support,
                        map: { ...support.map, pins: { ...support.map.pins, pointsOfInterest } },
                    },
                    readmeRelPath: 'sample-game/README.md',
                },
            ]);
        expect(row(true)).toContain('| exits, POIs, notes |');
        expect(row(false)).toContain('| exits, notes |');
    });

    it('names where the item icons come from: an HD pack, the game itself, or nothing', () => {
        const { support } = parseGameSupportReadme(SAMPLE_README);
        const cell = (icons: GameSupport['panels']['inventory']['icons']) =>
            renderSupportTable([
                {
                    support: {
                        ...support,
                        panels: {
                            ...support.panels,
                            inventory: { ...support.panels.inventory, icons, equipment: false },
                        },
                    },
                    readmeRelPath: 'r',
                },
            ]);
        expect(cell('rom')).toContain('game icons');
        expect(cell('extracted_hd')).toContain('HD icons');
        expect(cell('none')).not.toMatch(/icons/);
    });

    it.each([
        [
            'no item grid, game icons',
            { items: 'none', equipment: false, counters: true, icons: 'rom' },
            '| counters+game icons;',
        ],
        [
            'no item grid, no icons',
            { items: 'none', equipment: false, counters: true, icons: 'none' },
            '| counters;',
        ],
        [
            'no item grid, gear',
            { items: 'none', equipment: true, counters: true, icons: 'none' },
            '| gear+counters;',
        ],
        [
            'an item grid: its counters go unnamed',
            { items: 'full', equipment: false, counters: true, icons: 'none' },
            '| items (full);',
        ],
        ['nothing', { items: 'none', equipment: false, counters: false, icons: 'none' }, '| —;'],
    ] as const)('names the inventory: %s', (_, inventory, cell) => {
        const { support } = parseGameSupportReadme(SAMPLE_README);
        const table = renderSupportTable([
            {
                support: {
                    ...support,
                    panels: {
                        ...support.panels,
                        inventory: { ...support.panels.inventory, ...inventory },
                    },
                },
                readmeRelPath: 'r',
            },
        ]);
        expect(table).toContain(cell);
    });

    it('lists every pins flag, in order, when all are set', () => {
        const { support } = parseGameSupportReadme(SAMPLE_README);
        const pins = {
            exits: true,
            collectiblesOrItems: true,
            objectives: true,
            pointsOfInterest: true,
            autoHideCollected: true,
            customNotes: true,
            wayfinding: true,
        };
        const table = renderSupportTable([
            { support: { ...support, map: { ...support.map, pins } }, readmeRelPath: 'r' },
        ]);
        expect(table).toContain('| exits, items, objectives, POIs, auto-hide, wayfind, notes |');
    });

    /* 2026-12-14: the GameCube's and the PS3's route runs shared saves, which no label named
     * (The Wind Waker v0.1.0 borrowed attract_only) */
    it('takes a build verified with shared saves and badges it so', () => {
        const readme = SAMPLE_README.replace(
            'verification: live_route',
            'verification: shared_save',
        );
        const { support } = parseGameSupportReadme(readme);
        expect(support.builds[0]?.verification).toBe('shared_save');
        const table = renderSupportTable([{ support, readmeRelPath: 'sample-game/README.md' }]);
        expect(table).toContain('`N64E.0` (shared saves)');
    });

    it('renders and splices the top-level support matrix table deterministically', () => {
        const { support } = parseGameSupportReadme(SAMPLE_README);
        const table = renderSupportTable([{ support, readmeRelPath: 'sample-game/README.md' }]);
        expect(table).toContain('[Sample Game](sample-game/README.md)');
        expect(table).toContain('2D surfaces · per-room');
        const hostDoc = `# Games\n\n${SUPPORT_TABLE_START}\nold\n${SUPPORT_TABLE_END}\n`;
        const updated = spliceSupportTable(hostDoc, [
            { support, readmeRelPath: 'sample-game/README.md' },
        ]);
        expect(updated).toContain(table);
        expect(
            spliceSupportTable(updated, [{ support, readmeRelPath: 'sample-game/README.md' }]),
        ).toBe(updated);
    });
});
