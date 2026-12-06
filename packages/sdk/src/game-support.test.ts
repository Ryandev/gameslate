import { describe, expect, it } from 'vitest';
import {
    checkSupportAgainstCode,
    parseGameSupportReadme,
    renderSupportTable,
    spliceSupportTable,
    SUPPORT_TABLE_END,
    SUPPORT_TABLE_START,
} from './game-support.js';
import type { SupportCodeContext } from './game-support.js';
import type { PinRule } from './catalogue.js';
import type { GamePack } from './pack.js';
import type { GameManifest, MapLandmark as Landmark } from './registry.js';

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

## Known Gaps

None.

## Verification

Verified live.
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
        chips: [{ id: 'c1', label: 'Where?', prompt: 'Where?' }],
        pinRules: [],
    },
};

describe('game-support', () => {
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

    it('flags missing headings and drift between README frontmatter and code', () => {
        const { support, problems } = parseGameSupportReadme(
            SAMPLE_README.replace('## Known Gaps', '## Oops'),
        );
        expect(problems).toEqual(['missing required section "## Known Gaps"']);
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
                'a poi pin with a chestFlag and false',
                () => problemsFor(false, locations(pin({ chestFlag: 3 }))),
                0,
            ],
            [
                'a poi pin with a gsFlag and false',
                () => problemsFor(false, locations(pin({ gsFlag: { index: 0, mask: 1 } }))),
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
                /* the app's collected check gets the raw pin, so a kind rule misses it */
                "a kind-less pin with a kind: 'poi' rule, and false",
                () =>
                    problemsFor(false, locations(pin({ kind: undefined })), [
                        rule({ kind: 'poi' }),
                    ]),
                1,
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
