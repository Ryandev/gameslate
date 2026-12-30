import type { GameManifest, GameState, PackData } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { buildContextualChatPrompts } from './chat-chips.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { promptLiveState } from '../prompt/prompt-state.js';
import { oneLayerMap, pin, pos, state as baseState } from '../testing/fixtures.js';

/* CHAT-31: a room number is said only where the pack lists that room on a floor */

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

const chips = (rooms: number[], roomId: number | undefined) =>
    buildContextualChatPrompts({
        pack,
        manifest: manifestListing(rooms),
        state: stateIn(roomId),
        chatCount: 0,
        currentTier: 1,
        categoryShown: () => true,
        spoilers: EVERYTHING_SCOPE,
    });

const promptsOf = (rooms: number[], roomId: number | undefined) =>
    chips(rooms, roomId)
        .filter(c => c.id === 'dungeon-small-key' || c.id === 'next-step-temple')
        .map(c => c.prompt);

const stateBlock = (rooms: number[], roomId: number | undefined) =>
    promptLiveState({
        manifest: manifestListing(rooms),
        state: stateIn(roomId),
        recentEvents: [],
        hintGraph: null,
        diffLabel: undefined,
        stage: [],
        allObjectives: {},
        npcsLeftOut: 0,
        spoilers: EVERYTHING_SCOPE,
        unseenPins: 0,
    });

describe('CHAT-31: the room in the ready questions and the prompt', () => {
    it('a room a floor lists is named, as before', () => {
        const prompts = promptsOf([12], 12);
        expect(prompts).toHaveLength(2);
        for (const p of prompts) expect(p).toContain('Room 12');
    });

    it('a bare number no floor lists is left out: the place alone', () => {
        const prompts = promptsOf([12], 90210);
        expect(prompts).toHaveLength(2);
        for (const p of prompts) {
            expect(p).not.toContain('Room');
            expect(p).not.toContain('90210');
            expect(p).toContain('Temple');
        }
    });

    it('no room read: no "Room 0" either', () => {
        const prompts = promptsOf([0, 12], undefined);
        expect(prompts).toHaveLength(2);
        for (const p of prompts) expect(p).not.toContain('Room');
    });

    it('the prompt state block says roomId only for a listed room', () => {
        expect(JSON.parse(stateBlock([12], 12))).toHaveProperty('roomId', 12);
        expect(JSON.parse(stateBlock([12], 90210))).not.toHaveProperty('roomId');
        expect(JSON.parse(stateBlock([12], undefined))).not.toHaveProperty('roomId');
    });

    it('a listed room 0 read at a real position is still named', () => {
        const prompts = promptsOf([0], 0);
        expect(prompts).toHaveLength(2);
        for (const p of prompts) expect(p).toContain('Room 0');
    });

    it('a room listed only on a floor of another place is left out', () => {
        const manifest = manifestListing([12]);
        const temple = manifest.locations.temple;
        if (!temple) throw new Error('no temple');
        const other: GameManifest = {
            ...manifest,
            locations: { temple: { name: 'Temple' }, cave: temple },
        };
        const out = buildContextualChatPrompts({
            pack,
            manifest: other,
            state: stateIn(12),
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });
        for (const c of out) expect(c.prompt).not.toContain('Room 12');
    });
});
