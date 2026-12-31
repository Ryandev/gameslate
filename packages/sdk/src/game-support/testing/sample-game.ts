import type { GamePack } from '../../pack/pack.js';
import type { SupportCodeContext } from '../game-support.js';

/* A made-up game for the support tests: no real game's data (data-licensing.md). */

export const SAMPLE_YAML = `gameId: sample-game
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
    wayfindNudges: false`;

export const SAMPLE_BODY = `# Sample Game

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

/** A README as the plugin repos have it today: the YAML above, then the five sections. */
export const SAMPLE_README = `---\n${SAMPLE_YAML}\n---\n\n${SAMPLE_BODY}`;

export const SAMPLE_PACK: GamePack = {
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
        /* three questions: the sample's record says yes, and under three the count says partial */
        chips: [
            { id: 'c1', label: 'Where?', prompt: 'Where do I go from here?' },
            { id: 'c2', label: 'What next?', prompt: 'What should I do next?' },
            { id: 'c3', label: 'How?', prompt: 'How do I beat this part?' },
        ],
        pinRules: [],
    },
};

/** The code the sample README agrees with. */
export const SAMPLE_CONTEXT: SupportCodeContext = {
    pack: SAMPLE_PACK,
    sources: [
        {
            capabilities: ['location', 'map_2d', 'inventory', 'objectives', 'stats', 'chat_chips'],
            supportedBuildIds: new Map([['N64E.0', { region: 'us' }]]),
        },
    ],
    hasAssetExtractor: true,
};
