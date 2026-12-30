import { worldToMapPoint, type MapLayer } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { projectWorldToMap3D, unprojectMap3DToWorld } from './map-projection.js';
import { oneLayerMap } from '../testing/fixtures.js';

/* A rotated, scaled and offset layer, so the test isn't passing on an identity affine. */
const map = oneLayerMap([]);
const base = map.layers[0];
if (!base) throw new Error('fixture map has no layer');
const layer: MapLayer = { ...base, affine: [0.8, 0.1, 50, -0.1, 0.8, 60] };
const view = (yawDeg: number, pitchDeg: number) => ({
    layer,
    vbW: 400,
    vbH: 300,
    angles: { yawDeg, pitchDeg },
    pivotY: 0,
});
const pt = { x: 120, y: 45, z: -210, headingDeg: 90 };

describe('projectWorldToMap3D', () => {
    it('is the flat projection when looking straight down with north up', () => {
        const flat = worldToMapPoint(view(0, 90).layer, pt);
        const top = projectWorldToMap3D(view(0, 90), pt);
        expect(top.u).toBeCloseTo(flat.u, 4);
        expect(top.v).toBeCloseTo(flat.v, 4);
        expect(top.screenHeadingDeg).toBeCloseTo(flat.screenHeadingDeg, 4);
    });

    it('round-trips through unprojectMap3DToWorld when tilted and rotated', () => {
        const tilted = view(34, 46);
        const { u, v } = projectWorldToMap3D(tilted, { ...pt, y: 0 });
        const [x, , z] = unprojectMap3DToWorld(tilted, u, v, 0);
        expect(x).toBeCloseTo(pt.x, 1);
        expect(z).toBeCloseTo(pt.z, 1);
    });
});
