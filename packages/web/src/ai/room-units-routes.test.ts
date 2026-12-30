import type { GameManifest, MapLayer } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { resolveTrailFromReplyOrQuery } from './reply-actions.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { buildSpoilerSafeSystemPrompt } from '../prompt/system-prompt.js';
import { oneLayerMap, pin, pos, state } from '../testing/fixtures.js';
import { block, type LiveState } from '../testing/promptState.js';

/* MAP-618 (#1169): on a floor with `roomShift` the player's position is in a room's own units, so
 * no route starts from it and the AI is not given it as a world point beside the pins'. */

function manifestWith(over: Partial<MapLayer>): GameManifest {
    const map = oneLayerMap([
        pin('fountain', { label: 'Fountain', kind: 'poi', world: [300, 0, 100] }),
    ]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    map.layers[0] = { ...layer, rooms: [3, 7], ...over };
    return {
        schemaVersion: 1,
        gameId: 'game',
        requiresStateSchema: 2,
        title: 'Game',
        capabilities: [],
        locations: { temple: { name: 'Temple', map } },
        items: {},
    };
}
const shifted = manifestWith({ roomShift: { '3': [10, 0] } });
const plain = manifestWith({});
const at = (roomId: number) => state({ position: pos(5, 0, 6, roomId) });

const route = (manifest: GameManifest, roomId: number) =>
    resolveTrailFromReplyOrQuery({
        replyText: 'Go to the Fountain. [[TRAIL:fountain|Fountain]]',
        userQuery: 'where is the fountain',
        manifest,
        state: at(roomId),
        maxTier: 2,
        categoryShown: () => true,
        spoilers: EVERYTHING_SCOPE,
    }).trail;

const coords = (manifest: GameManifest, roomId: number) =>
    (
        JSON.parse(
            block(
                buildSpoilerSafeSystemPrompt({
                    manifest,
                    hintGraph: null,
                    state: at(roomId),
                    recentEvents: [],
                    maxTier: 2,
                    categoryShown: () => true,
                    spoilers: EVERYTHING_SCOPE,
                }),
            ),
        ) as LiveState
    ).playerCoords;

describe('MAP-618: the AI is not given a room-unit position as a world point', () => {
    it('a route has no Start on a floor with roomShift, whether or not the room has a shift', () => {
        for (const room of [3, 7]) {
            const waypoints = route(shifted, room)?.waypoints ?? [];
            expect(waypoints).toHaveLength(1);
            expect(waypoints.map(w => w.label)).not.toContain('Start');
        }
    });

    it('a route starts at the player on a floor without it, as before', () => {
        const waypoints = route(plain, 7)?.waypoints ?? [];
        expect(waypoints).toHaveLength(2);
        expect(waypoints[0]?.label).toBe('Start');
    });

    it('the prompt names no player coordinates on such a floor, and does without it', () => {
        expect(coords(shifted, 3)).toBeNull();
        expect(coords(shifted, 7)).toBeNull();
        expect(coords(plain, 7)).toEqual([5, 0, 6]);
    });
});
