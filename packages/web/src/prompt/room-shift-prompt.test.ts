import type { GameManifest, MapLayer, RoomThing } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { promptParts } from '../testing/chatCase.js';
import { oneLayerMap, packData, pin, pos, state } from '../testing/fixtures.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { buildSpoilerSafeSystemPrompt } from './system-prompt.js';

/* MAP-624 (#1169): what the AI is told of how far things are and which is nearest is measured from
 * the player as a world point, where a floor shifts its rooms. Room 8 lies 1000 along; the player
 * stands at its (5, 0), which is the world's (1005, 0). */

const thing = (id: string, kind: string, world: [number, number, number]): RoomThing => ({
    id,
    kind,
    room: 8,
    world,
});
const catalogue = {
    roomThings: [
        { id: 'plate', name: 'Heavy plate' },
        { id: 'block', name: 'Stone block' },
    ],
};

function manifestWith(over: Partial<MapLayer>): GameManifest {
    const map = oneLayerMap([
        pin('near', { label: 'Near door', world: [1010, 0, 0] }),
        pin('far', { label: 'Far door', world: [10, 0, 0] }),
    ]);
    const layers = map.layers.map(l => ({
        ...l,
        rooms: [8, 9],
        things: [
            thing('p', 'plate', [1055, 0, 0]),
            thing('b', 'block', [1025, 0, 0]),
            { ...thing('q', 'plate', [1, 0, 0]), room: 9 },
        ],
        ...over,
    }));
    return {
        schemaVersion: 1,
        gameId: 'game',
        requiresStateSchema: 2,
        title: 'Game',
        capabilities: ['location'],
        locations: { mill: { name: 'The Mill', map: { ...map, layers } } },
        items: {},
    };
}
const shifted = manifestWith({ roomShift: { '8': [1000, 0] } });
const plain = manifestWith({});

function promptAt(manifest: GameManifest, roomId: number): string {
    const s = state({ locationId: 'mill', position: pos(5, 0, 0, roomId) });
    return buildSpoilerSafeSystemPrompt({
        manifest,
        hintGraph: null,
        state: s,
        recentEvents: [],
        maxTier: 2,
        categoryShown: () => true,
        spoilers: { ...EVERYTHING_SCOPE, here: 'mill' },
        pack: packData(catalogue),
    });
}
const part = (text: string, name: string) => promptParts(text).find(p => p.name === name)?.text;
const json = (text: string, name: string): unknown => JSON.parse(part(text, name) ?? 'null');

describe('MAP-624: how far, and what is nearest, is from the player as a world point', () => {
    it('ROOM says how far each thing is from the shifted spot, nearest first', () => {
        const room = json(promptAt(shifted, 8), 'ROOM') as {
            things: { thing: string; where: string }[];
        };
        expect(room.things.map(t => t.thing)).toEqual(['Stone block', 'Heavy plate']);
        expect(room.things[0]?.where).toMatch(/^20 m away/);
        expect(room.things[1]?.where).toMatch(/^50 m away/);
    });

    it('ROOM, from a floor without the field, is from the spot the game gives, as before', () => {
        const room = json(promptAt(plain, 8), 'ROOM') as { things: { where: string }[] };
        expect(room.things[0]?.where).toMatch(/^1020 m away/);
    });

    it('MAP_LANDMARKS puts the pin nearest the shifted spot first', () => {
        const ids = (json(promptAt(shifted, 8), 'MAP_LANDMARKS') as { id: string }[]).map(
            p => p.id,
        );
        expect(ids.indexOf('near')).toBeLessThan(ids.indexOf('far'));
    });

    it('MAP_LANDMARKS, from a floor without the field, is nearest the spot the game gives', () => {
        const ids = (json(promptAt(plain, 8), 'MAP_LANDMARKS') as { id: string }[]).map(p => p.id);
        expect(ids.indexOf('far')).toBeLessThan(ids.indexOf('near'));
    });

    it('MAP-625: people in rooms are placed through the shift, nearest first, an unplaced room last', () => {
        /* A (room 9, spot 1) is small in its own units but far in the world; B (room 8, spot 300)
         * the other way about; C names a room the table lacks */
        const npc = (id: string, x: number, roomId: number) => ({
            id,
            label: `Person ${id}`,
            x,
            y: 0,
            z: 0,
            roomId,
        });
        const manifest = manifestWith({ roomShift: { '8': [1000, 0], '9': [5000, 0] } });
        const landmarksOf = (m: GameManifest) => {
            const s = state({
                locationId: 'mill',
                position: pos(5, 0, 0, 8),
                npcs: [npc('a', 1, 9), npc('c', 0, 7), npc('b', 3000, 8)],
            });
            const text = buildSpoilerSafeSystemPrompt({
                manifest: m,
                hintGraph: null,
                state: s,
                recentEvents: [],
                maxTier: 2,
                categoryShown: () => true,
                spoilers: { ...EVERYTHING_SCOPE, here: 'mill' },
                pack: packData(catalogue),
            });
            return (json(text, 'MAP_LANDMARKS') as { id: string; coords?: number[] }[]).filter(l =>
                ['a', 'b', 'c'].includes(l.id),
            );
        };
        const got = landmarksOf(manifest);
        expect(got.map(l => l.id)).toEqual(['b', 'a', 'c']);
        expect(got[0]?.coords).toEqual([4000, 0, 0]);
        expect(got[1]?.coords).toEqual([5001, 0, 0]);
        expect(got[2]).not.toHaveProperty('coords');
        /* without the field: the spot the game gives, as before */
        const before = landmarksOf(plain);
        expect(before.map(l => l.id)).toEqual(['a', 'c', 'b']);
        expect(before[2]?.coords).toEqual([3000, 0, 0]);
    });

    it('a room the table lacks gives no distance, only that the thing is in the room', () => {
        const room = json(promptAt(shifted, 9), 'ROOM') as { things: { where: string }[] };
        expect(room.things.map(t => t.where)).toEqual(['in your room']);
        const plainRoom = json(promptAt(plain, 9), 'ROOM') as { things: { where: string }[] };
        expect(plainRoom.things[0]?.where).toMatch(/m away|where you stand/);
    });
});
