import type { GameManifest, GameState, SpoilerLevel } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { buildSpoilerSafeSystemPrompt } from './system-prompt.js';
import { cellMap, hint, hintGraph, oneLayerMap, packData, pin } from '../testing/fixtures.js';
import { block, section, type LiveState } from '../testing/promptState.js';
import { scopeAt } from '../testing/spoilers.js';

/* SPOILERS-15: what the chat's model is given at each level, cut before the prompt is built */

const pack = packData({
    items: [
        { id: 'bow', label: 'Fairy Bow' },
        { id: 'sword', label: 'Kokiri Sword' },
    ],
    /* the flags the pack reads, so the prompt names them */
    missions: [
        { id: 'saria', title: 'Meet Saria', group: 'main', done: { flag: 'met_saria' } },
        { id: 'spider', title: 'Clear the web', group: 'main', done: { flag: 'beat_gohma' } },
    ],
});
const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: ['location'],
    locations: {
        temple: {
            name: 'Forest Temple',
            /* seeded apart: one done, one open naming the unseen bow, one open naming nothing */
            objectives: [
                { id: 'torches', label: 'Light the torches' },
                { id: 'fetch', label: 'Fetch the Fairy Bow' },
                { id: 'gate', label: 'Open the gate' },
            ],
            map: oneLayerMap([
                pin('chest', { label: 'Big chest', context: 'Holds the Fairy Bow' }),
                pin('boss_door', { label: 'Boss door', revealWhen: { flag: 'beat_gohma' } }),
            ]),
        },
        cellar: { name: 'Shadow Cellar' },
    },
    items: {},
};
const baseState: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'temple',
    position: null,
    inventory: ['sword'],
    objectives: { torches: 'complete', fetch: 'incomplete', gate: 'incomplete' },
    flags: { met_saria: true, beat_gohma: false },
};
const stageLabels = (p: string) =>
    (live(p).stageObjectives as { label: string }[]).map(o => o.label);
const statusIds = (p: string) => Object.keys(live(p).allObjectivesStatus);

function prompt(level: SpoilerLevel, reveals: string[] = [], over: Partial<GameState> = {}) {
    const state = { ...baseState, ...over };
    return buildSpoilerSafeSystemPrompt({
        manifest,
        pack,
        hintGraph: hintGraph(
            hint('h1', 'The Fairy Bow is upstairs'),
            hint('h2', 'Look behind the falls'),
            hint('h3', 'The key waits in the Shadow Cellar'),
        ),
        state,
        recentEvents: [],
        maxTier: 2,
        categoryShown: () => true,
        progressFacts: ['Has the Kokiri Sword', 'Fairy Bow not found yet'],
        spoilers: scopeAt(level, { catalogue: pack.catalogue, state, manifest, reveals }),
    });
}
const live = (p: string) => JSON.parse(block(p)) as LiveState;
const pins = (p: string) =>
    (JSON.parse(section(p, 'MAP_LANDMARKS')) as { label: string; context?: string }[]).map(l =>
        [l.label, l.context ?? ''].join(': '),
    );

describe('SPOILERS-15: the chat at each level', () => {
    it('level 3 gives the model what it was always given', () => {
        const p = prompt('all');
        expect(p).toContain('Fairy Bow');
        expect(live(p).flags).toEqual({ met_saria: true, beat_gohma: false });
        expect(pins(p)).toEqual(['Big chest: Holds the Fairy Bow', 'Boss door: ']);
        expect(p).toContain('you may name what');
        /* the hint naming an area not visited: what the levels below must drop */
        expect(p).toContain('Shadow Cellar');
    });

    it.each(['left', 'found'] as const)("level %s names nothing the player hasn't seen", level => {
        const p = prompt(level);
        /* the bow isn't found: no fact, hint, pin context or flag names it */
        expect(p).not.toContain('Fairy Bow');
        expect(live(p).flags).toEqual({ met_saria: true });
        expect(live(p).progressFacts).toEqual(['Has the Kokiri Sword']);
        /* the chest is drawn by name (its context dropped); the boss door is kept back */
        expect(pins(p)).toEqual(['Big chest: ']);
        expect(p).not.toContain('Shadow Cellar');
    });

    it('level 2 says how many it kept back and lets the model say how many are left', () => {
        const p = prompt('left');
        expect(live(p).notShown).toMatch(/kept back by the player's spoiler setting/);
        expect(live(p).notShown).toMatch(/1 flag/);
        expect(live(p).notShown).toMatch(/1 map spot/);
        expect(p).toContain('you may say how many things are left');
        /* a hint naming nothing unseen stays */
        expect(p).toContain('Look behind the falls');
    });

    it('level 1 counts nothing, and gives no curated hints', () => {
        const p = prompt('found');
        expect(live(p).notShown ?? '').not.toMatch(/kept back/);
        expect(p).not.toContain('Look behind the falls');
        expect(p).toContain("name nothing they haven't found or reached yet");
    });

    it('SPOILERS-13: a revealed thing reaches the model', () => {
        const p = prompt('left', ['item:bow', 'pin:temple/boss_door']);
        expect(p).toContain('Holds the Fairy Bow');
        expect(pins(p)).toContain('Boss door: ');
    });
});

describe("SPOILERS-15: the area's objectives and unread items at each level", () => {
    it('level 3 names every objective', () => {
        const p = prompt('all');
        expect(stageLabels(p)).toEqual([
            'Light the torches',
            'Fetch the Fairy Bow',
            'Open the gate',
        ]);
        expect(statusIds(p)).toEqual(expect.arrayContaining(['torches', 'fetch', 'gate']));
    });

    it('level 2 names the done ones and the open ones naming nothing unseen, and counts the rest', () => {
        const p = prompt('left');
        expect(stageLabels(p)).toEqual(['Light the torches', 'Open the gate']);
        expect(statusIds(p)).toEqual(['torches']);
        expect(live(p).notShown).toMatch(/3 objectives/);
    });

    it('level 1 names only the done ones, and counts nothing', () => {
        const p = prompt('found');
        expect(stageLabels(p)).toEqual(['Light the torches']);
        expect(statusIds(p)).toEqual(['torches']);
        expect(live(p).notShown ?? '').not.toMatch(/objective/);
    });

    it('items not read are counted at level 2, never named below level 3', () => {
        const unread = { inventory: [], inventoryUnread: ['sword'] };
        expect(live(prompt('all', [], unread)).inventoryNotRead).toEqual(['Kokiri Sword']);
        for (const level of ['left', 'found'] as const) {
            const p = prompt(level, [], unread);
            expect(live(p).inventoryNotRead).toBeUndefined();
            /* (the pack's own fact "Has the Kokiri Sword" may still say it: unread isn't unseen) */
            expect(block(p)).not.toMatch(/"inventory[^"]*":[^}]*Kokiri Sword/);
        }
        expect(live(prompt('left', [], unread)).notShown).toMatch(/1 item/);
    });
});

describe('MAP-99: the chat names no pin in a cell the level leaves out', () => {
    it('SPOILERS-15: a pin of an unexplored cell is no name for the model, at level 1', () => {
        const withCells: GameManifest = {
            ...manifest,
            locations: {
                ...manifest.locations,
                temple: {
                    name: 'Forest Temple',
                    map: cellMap(
                        [
                            pin('vault', { label: 'Vault door', kind: 'entry', cell: 'b' }),
                            pin('hall', { label: 'Hall door', kind: 'entry', cell: 'a' }),
                        ],
                        ['a', 'b'],
                    ),
                },
            },
        };
        const state = { ...baseState, flags: { a: true, b: false } };
        const names = (level: SpoilerLevel) =>
            (
                JSON.parse(
                    section(
                        buildSpoilerSafeSystemPrompt({
                            manifest: withCells,
                            pack,
                            hintGraph: hintGraph(hint('h1', 'Look behind the falls')),
                            state,
                            recentEvents: [],
                            maxTier: 2,
                            categoryShown: () => true,
                            progressFacts: [],
                            spoilers: scopeAt(level, {
                                catalogue: pack.catalogue,
                                state,
                                manifest: withCells,
                            }),
                        }),
                        'MAP_LANDMARKS',
                    ),
                ) as { label: string }[]
            ).map(l => l.label);
        expect(names('found')).toEqual(['Hall door']);
        expect(names('all')).toEqual(['Vault door', 'Hall door']);
    });
});

describe('MAP-152: the chat names no live actor in a cell the level leaves out', () => {
    const withCells: GameManifest = {
        ...manifest,
        locations: {
            ...manifest.locations,
            temple: { name: 'Forest Temple', map: cellMap([], ['a', 'b']) },
        },
    };
    const at = { x: 0, y: 0, z: 0 };
    const state: GameState = {
        ...baseState,
        flags: { a: true, b: false },
        enemies: [
            { id: 'e1', label: 'Zorbax', cell: 'b', ...at },
            { id: 'e2', label: 'Quillon', cell: 'a', ...at },
        ],
        npcs: [{ id: 'n1', label: 'Hollis', cell: 'b', ...at }],
    };
    const promptAt = (level: SpoilerLevel) =>
        buildSpoilerSafeSystemPrompt({
            manifest: withCells,
            pack,
            hintGraph: hintGraph(hint('h1', 'Look behind the falls')),
            state,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            progressFacts: [],
            spoilers: scopeAt(level, { catalogue: pack.catalogue, state, manifest: withCells }),
        });

    it('keeps their names out at level 1 and leaves them in at level 3', () => {
        const found = promptAt('found');
        expect(found).toContain('Quillon');
        expect(found).not.toContain('Zorbax');
        expect(found).not.toContain('Hollis');
        const all = promptAt('all');
        expect(all).toContain('Zorbax');
        expect(all).toContain('Hollis');
    });
});
