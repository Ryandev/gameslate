import type { GameManifest, GameState, PackData } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { buildContextualChatPrompts } from './chat-chips.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { oneLayerMap, pin, pos, state as baseState } from '../testing/fixtures.js';

/* CHAT-31: no ready-made question says a room number */

const pack: PackData = {
    id: 'test',
    title: 'Test',
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [],
        counters: [{ id: 'keys', label: 'Keys', role: 'keys' }],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
};

function manifestListing(rooms: number[]): GameManifest {
    const map = oneLayerMap([pin('key_chest', { label: 'Small Key Chest', kind: 'objective' })]);
    const [floor] = map.layers;
    if (!floor) throw new Error('no floor');
    return {
        schemaVersion: 1,
        gameId: 'test',
        requiresStateSchema: 2,
        title: 'Test',
        capabilities: [],
        items: {},
        locations: { temple: { name: 'Temple', map: { ...map, layers: [{ ...floor, rooms }] } } },
    };
}

const stateIn = (roomId: number | undefined): GameState =>
    baseState({
        locationId: 'temple',
        counters: { keys: 0 },
        position: roomId === undefined ? null : pos(0, 0, 0, roomId),
    });

const promptsOf = (rooms: number[], roomId: number | undefined) =>
    buildContextualChatPrompts({
        pack,
        manifest: manifestListing(rooms),
        state: stateIn(roomId),
        chatCount: 0,
        currentTier: 1,
        categoryShown: () => true,
        spoilers: EVERYTHING_SCOPE,
    })
        .filter(c => c.id === 'dungeon-small-key' || c.id === 'next-step-temple')
        .map(c => c.prompt);

describe('CHAT-31: the ready questions name the place and never a room', () => {
    it.each([
        ['a room a floor lists', [12], 12],
        ['a number no floor lists', [12], 90210],
        ['a listed room 0', [0], 0],
        ['no room read', [0, 12], undefined],
    ] as const)('%s: the place alone', (_name, rooms, roomId) => {
        const prompts = promptsOf([...rooms], roomId);
        expect(prompts).toHaveLength(2);
        for (const p of prompts) {
            expect(p).toContain('Temple');
            expect(p).not.toContain('Room');
            expect(p).not.toMatch(/\d{2,}/);
        }
    });
});
