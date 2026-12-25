import { describe, expect, it } from 'vitest';
import { isTurnedOrTilted } from '../hooks/useMapView.js';
import { baseMapKind } from './base-map-kind.js';
import { hybridLinesOn, meshLifted, withMapMode, type MapMode } from './map-mode.js';

const doom = { hasMeshLayer: true, renderedMapUrl: null };

describe('MAP-216: the lift is for a flat textured mesh with no picture of its own, in Render and Hybrid', () => {
    it.each([
        ['render', true],
        ['hybrid', true],
        ['outline', false],
    ] as const)(
        'MAP-216: Doom-like mesh in %s: %s (tilted Outline is left as it is)',
        (mode, lifted) => {
            expect(meshLifted({ ...doom, mode })).toBe(lifted);
        },
    );

    it('MAP-216: a pack that paints its own pictures, and a floor with no mesh, are never lifted', () => {
        for (const mode of ['render', 'outline', 'hybrid'] as const) {
            expect(meshLifted({ hasMeshLayer: true, renderedMapUrl: '/maps/f.webp', mode })).toBe(
                false,
            );
            expect(meshLifted({ hasMeshLayer: false, renderedMapUrl: null, mode })).toBe(false);
        }
    });
});

describe('MAP-212: the pick is written for an older app too', () => {
    it.each(['render', 'hybrid', 'outline'] as MapMode[])('MAP-212: %s', mode => {
        const saved = withMapMode({ showSecrets: true }, mode);
        expect(saved).toMatchObject({ showSecrets: true, mapMode: mode });
        expect(saved.preferRenderedMaps).toBe(mode !== 'outline');
    });
});

describe('MAP-215: the lines and the mesh agree on what is flat', () => {
    it.each([
        [89.3, 0, true],
        [89.1, 0, false],
        [90, 0.5, true],
        [90, 0.7, false],
    ])(
        'pitch %s, yaw %s: lines %s, and the mesh is the view exactly when they are not',
        (pitchDeg, yawDeg, lines) => {
            const tilted = isTurnedOrTilted({ pitchDeg, yawDeg });
            expect(hybridLinesOn('hybrid', tilted)).toBe(lines);
            const kind = baseMapKind({
                hasMesh: true,
                tilted,
                showRendered: true,
                pitchDeg,
                hasRenderedUrl: true,
                hasVector: true,
            });
            expect(kind).toBe(lines ? 'rendered' : 'mesh');
        },
    );
});
