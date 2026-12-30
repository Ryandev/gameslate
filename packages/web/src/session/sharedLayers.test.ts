import { describe, expect, it } from 'vitest';
import { GameManifestSchema, type MapLayer } from '@mabelguide/sdk';
import { isSharedFloor, withSharedFloors } from './sharedLayers.js';

/* MAP-501 (#794): the floors a game declares once are the floors of each place it is offered in,
 * wherever the app reads a place's floors. */

const layer = (id: string): MapLayer => ({
    id,
    name: id,
    priority: 0,
    rooms: [],
    svg: `${id}.svg`,
    affine: [1, 0, 0, 0, -1, 0],
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: ['a', 'b', 'c'].map((i, n) => ({ id: i, label: i, world: [n, 0, n] })),
});
const place = (id: string) => ({
    name: id,
    map: {
        viewBox: [100, 100] as [number, number],
        hysteresisMs: 500,
        layers: [layer(`${id}_f1`)],
    },
});
const manifest = (extra: object) =>
    GameManifestSchema.parse({
        schemaVersion: 1,
        gameId: 'g',
        requiresStateSchema: 1,
        title: 'G',
        capabilities: [],
        locations: { a: place('a'), b: place('b'), bare: { name: 'bare' } },
        items: {},
        ...extra,
    });

describe('MAP-501: the floors a place is offered', () => {
    const drawn = (m: ReturnType<typeof manifest>, id: string) => {
        const map = m.locations[id]?.map;
        if (!map) throw new Error('no map');
        return withSharedFloors(m, id, map);
    };
    it('are its own, then each shared floor offered in it, marked as shared', () => {
        const m = manifest({ sharedLayers: [layer('whole')] });
        expect(drawn(m, 'a').layers.map(l => l.id)).toEqual(['a_f1', 'whole']);
        expect(drawn(m, 'b').layers.map(isSharedFloor)).toEqual([false, true]);
    });
    it("leave the manifest's own places exactly as they were, for every other reader", () => {
        const m = manifest({ sharedLayers: [layer('whole')] });
        drawn(m, 'a');
        expect(m.locations.a?.map?.layers.map(l => l.id)).toEqual(['a_f1']);
    });
    it('leave a game that declares none exactly as it was', () => {
        const m = manifest({});
        const map = m.locations.a?.map;
        if (!map) throw new Error('no map');
        expect(withSharedFloors(m, 'a', map)).toBe(map);
    });
});
