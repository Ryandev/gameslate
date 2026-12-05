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
import type { GamePack } from './pack.js';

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
