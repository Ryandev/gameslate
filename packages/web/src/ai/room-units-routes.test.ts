import type { GameManifest, MapLayer } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { resolveTrailFromReplyOrQuery } from './reply-actions.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { buildSpoilerSafeSystemPrompt } from '../prompt/system-prompt.js';
import { oneLayerMap, packData, pin, pos, state } from '../testing/fixtures.js';
import { block, type LiveState } from '../testing/promptState.js';

/* MAP-624 (#1169): on a floor with `roomShift` the player's position is in a room's own units; the
 * route's start, the distances and the bearing, and the coordinates the AI is given are of the
 * player as a world point, the frame the pins are in, and none where their room has no shift. */

function manifestWith(over: Partial<MapLayer>): GameManifest {
    const map = oneLayerMap([
        pin('fountain', { label: 'Fountain', kind: 'poi', world: [300, 0, 100] }),
        pin('bell', { label: 'Bell', kind: 'poi', world: [700, 0, 100] }),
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
/* room 3's spot (5, 6) lies at the world point (300, 100): on the Fountain */
const shifted = manifestWith({ roomShift: { '3': [295, 94] } });
const plain = manifestWith({});
const at = (roomId: number) => state({ position: pos(5, 0, 6, roomId) });

const route = (manifest: GameManifest, roomId: number) =>
    resolveTrailFromReplyOrQuery({
        replyText: 'Go to the Bell. [[TRAIL:bell|Bell]]',
        userQuery: 'where is the bell',
        manifest,
        state: at(roomId),
        maxTier: 2,
        categoryShown: () => true,
        spoilers: EVERYTHING_SCOPE,
    }).trail;

const nudged = (manifest: GameManifest, roomId: number) =>
    resolveTrailFromReplyOrQuery({
        replyText: 'Head on.',
        userQuery: 'Give me a directional nudge',
        manifest,
        state: at(roomId),
        maxTier: 1,
        pack: packData(),
        categoryShown: () => true,
        spoilers: EVERYTHING_SCOPE,
        multiWayfind: true,
    }).actions.flatMap(a => (a.kind === 'waypoint' ? [a.targetName] : []));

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

describe('MAP-624: the AI is given the player as a world point', () => {
    it('a route starts at the shifted spot, and has no start from a room the table lacks', () => {
        const start = (roomId: number) =>
            route(shifted, roomId)?.waypoints.filter(w => w.label === 'Start');
        expect(start(3)?.map(w => w.world)).toEqual([[300, 0, 100]]);
        expect(start(7)).toEqual([]);
        expect(route(shifted, 7)?.waypoints).toHaveLength(1);
    });

    it('a route starts at the player on a floor without it, as before', () => {
        const waypoints = route(plain, 7)?.waypoints ?? [];
        expect(waypoints).toHaveLength(2);
        expect(waypoints[0]).toMatchObject({ label: 'Start', world: [5, 0, 6] });
    });

    it('the prompt gives the shifted spot beside the pins, none for a room without a shift', () => {
        expect(coords(shifted, 3)).toEqual([300, 0, 100]);
        expect(coords(shifted, 7)).toBeNull();
        expect(coords(plain, 7)).toEqual([5, 0, 6]);
    });

    it('a nudge leaves out the pin the player stands at, by the world distance', () => {
        expect(nudged(shifted, 3)).not.toContain('Fountain');
        expect(nudged(shifted, 3)).toContain('Bell');
        /* from the room's own (5, 6) the Fountain is far, as it is on a floor without the field */
        expect(nudged(plain, 7)).toContain('Fountain');
    });

    it('a nudge from a room the table lacks measures nothing, so leaves out no pin', () => {
        expect(nudged(shifted, 7)).toContain('Fountain');
    });
});
