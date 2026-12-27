import { describe, expect, it } from 'vitest';
import { GameManifestSchema, type MapLayer } from '@gameslate/sdk';
import { withPlaceLayers } from './sharedLayers.js';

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
    it('are its own, then each shared floor offered in it', () => {
        const m = withPlaceLayers(manifest({ sharedLayers: [layer('whole')] }));
        expect(m.locations.a?.map?.layers.map(l => l.id)).toEqual(['a_f1', 'whole']);
        expect(m.locations.b?.map?.layers.map(l => l.id)).toEqual(['b_f1', 'whole']);
        expect(m.locations.bare?.map).toBeUndefined();
        expect(m).not.toHaveProperty('sharedLayers');
    });
    it('leave a game that declares none exactly as it was', () => {
        const m = manifest({});
        expect(withPlaceLayers(m)).toBe(m);
    });
});
