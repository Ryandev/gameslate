import { worldToMapPoint, type MapLayer } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { findNoteDraft, playerNotePoint } from '../notes/note-draft.js';
import { findPinOnMap, nudgeTrail } from '../chat/nudge.js';
import { pinPlaceOf, type StepArtDeps } from '../prompt/step-art.js';
import { oneLayerMap, pin } from '../testing/fixtures.js';
import { drawnAt } from '../testing/spoilers.js';
import { floorTransition, floorTransitionIn } from './floorTransition.js';
import { findUnprojectMap3DToWorld, projectWorldToMap3D } from './map-projection.js';

/* A hand-made camera at the origin looking down +z: u = 100 x / z + 200, v = -100 y / z + 150. */
const CAMERA: NonNullable<MapLayer['camera']> = [100, 0, 200, 0, 0, -100, 150, 0, 0, 0, 1, 0];

const place = oneLayerMap([pin('p', { world: [10, 5, 20] })]);
const fixtureLayer = place.layers[0];
if (!fixtureLayer) throw new Error('fixture map has no layer');
const flat: MapLayer = { ...fixtureLayer, affine: [1, 0, 0, 0, 1, 0] };
const layer: MapLayer = { ...flat, camera: CAMERA, viewBox: [400, 300] };
/* the floor's own canvas (400 x 300) is not the place's (100 x 100) */
const view = (angles = { yawDeg: 0, pitchDeg: 90 }) => ({
    layer,
    vbW: 400,
    vbH: 300,
    angles,
    pivotY: 0,
});
const at = { x: 10, y: 5, z: 20, headingDeg: 90 };

describe('MAP-544: the Map projects a camera floor through its camera', () => {
    it('MAP-544: a world point is where the camera puts it', () => {
        const p = projectWorldToMap3D(view(), at);
        expect(p.u).toBeCloseTo(250, 9);
        expect(p.v).toBeCloseTo(125, 9);
        expect(p.screenHeadingDeg).toBeCloseTo(90, 9);
    });

    it('MAP-544: a layer without a camera projects as it did, flat and 3D alike', () => {
        const v = { ...view(), layer: flat };
        expect(projectWorldToMap3D(v, at)).toEqual({
            ...worldToMapPoint(flat, at),
            floorU: 10,
            floorV: 20,
        });
    });
});

describe('MAP-547: tilt and rotation are off on a camera floor', () => {
    it('MAP-547: the same pixel at any yaw and pitch', () => {
        const a = projectWorldToMap3D(view({ yawDeg: 0, pitchDeg: 90 }), at);
        const b = projectWorldToMap3D(view({ yawDeg: 70, pitchDeg: 30 }), at);
        expect(b).toEqual(a);
    });

    it('MAP-547: the floor change is apart, to or from it', () => {
        const other: MapLayer = { ...flat, id: 'g' };
        expect(floorTransition(layer, other, [100, 100])).toEqual({ kind: 'apart' });
        expect(floorTransition(other, layer, [100, 100])).toEqual({ kind: 'apart' });
        expect(floorTransition(layer, layer, [100, 100])).toEqual({ kind: 'apart' });
        expect(floorTransitionIn({ viewBox: [100, 100] }, other, { ...other, id: 'h' })).toEqual({
            kind: 'same',
        });
    });
});

describe('MAP-546: a tap on a camera floor', () => {
    it('MAP-546: inverts the projection on the plane y = fallbackY, tilted or not', () => {
        const p = projectWorldToMap3D(view(), at);
        for (const angles of [
            { yawDeg: 0, pitchDeg: 90 },
            { yawDeg: 50, pitchDeg: 40 },
        ]) {
            const w = findUnprojectMap3DToWorld(view(angles), p.u, p.v, 5);
            expect(w?.[0]).toBeCloseTo(10, 6);
            expect(w?.[1]).toBe(5);
            expect(w?.[2]).toBeCloseTo(20, 6);
        }
    });

    it('MAP-546: a layer without a camera unprojects as it did', () => {
        const v = { ...view(), layer: flat, angles: { yawDeg: 34, pitchDeg: 46 } };
        const here = findUnprojectMap3DToWorld(v, 30, 40, 2);
        expect(here).toEqual(findUnprojectMap3DToWorld({ ...v, layer: { ...flat } }, 30, 40, 2));
        expect(here).toHaveLength(3);
    });

    it('MAP-546: a tap above the horizon drops no note; one below drops it at the plane', () => {
        const base = { view: view(), tilted: false, playerY: -5, now: 1, random: () => 0.5 };
        expect(findNoteDraft({ ...base, u: 200, v: 100 })).toBeUndefined();
        const drop = findNoteDraft({ ...base, u: 200, v: 200 });
        expect(drop?.world[1]).toBe(-5);
    });

    it('MAP-549: the player behind the camera is not offered as a note spot', () => {
        expect(playerNotePoint(view(), { x: 0, y: 0, z: -5, headingDeg: 0 })).toBeNull();
    });
});

describe('MAP-549: behind the camera and past the edge', () => {
    it('MAP-549: a point behind the camera is not drawn', () => {
        const p = projectWorldToMap3D(view(), { x: 1, y: 1, z: -3, headingDeg: 0 });
        expect(p.behindCamera).toBe(true);
        expect(Number.isNaN(p.u)).toBe(true);
    });

    it("MAP-549: a point past the edge is kept inside the floor's own viewBox, not the place's", () => {
        const right = projectWorldToMap3D(view(), { x: 1000, y: 0, z: 20, headingDeg: 0 });
        expect(right.u).toBeCloseTo(386, 9);
        const low = projectWorldToMap3D(view(), { x: 0, y: -1000, z: 20, headingDeg: 0 });
        expect(low.v).toBeCloseTo(286, 9);
        /* inside the floor but outside the place's 100 x 100: untouched */
        const inside = projectWorldToMap3D(view(), at);
        expect(inside.u).toBeCloseTo(250, 9);
    });
});

describe('MAP-549: a pin is kept whole inside the edge on a phone', () => {
    /* a pin is 22 px wide and a phone's Map 320 px across at the narrowest: its middle stays
     * 11 px = 3.5% of the floor's width in, on both axes (a unit is as long across as down) */
    it('MAP-549: a place past the edge lands at least half a pin inside, on every side', () => {
        const right = projectWorldToMap3D(view(), { x: 1000, y: 0, z: 20, headingDeg: 0 });
        expect(right.u).toBeLessThanOrEqual(400 - 14);
        const left = projectWorldToMap3D(view(), { x: -1000, y: 0, z: 20, headingDeg: 0 });
        expect(left.u).toBeGreaterThanOrEqual(14);
        const low = projectWorldToMap3D(view(), { x: 0, y: -1000, z: 20, headingDeg: 0 });
        expect(low.v).toBeLessThanOrEqual(300 - 14);
        const high = projectWorldToMap3D(view(), { x: 0, y: 1000, z: 20, headingDeg: 0 });
        expect(high.v).toBeGreaterThanOrEqual(14);
    });
});

describe('MAP-548: a step marks its place through the shared projection', () => {
    const map = { ...place, layers: [layer] };
    const deps: StepArtDeps = {
        gameId: 'g',
        imageExt: 'webp',
        rev: undefined,
        localMaps: new Set(['f1']),
        localActors: undefined,
        actorNotes: undefined,
        iconFor: () => null,
        iconSrc: () => null,
        mapOf: () => map,
        drawnIn: () => drawnAt('left'),
    };

    it("MAP-548: the spot is the camera's, over the floor's own viewBox", () => {
        const got = pinPlaceOf(deps, { pinId: 'p', locationId: 'here' }, () => false);
        expect(got?.at?.fu).toBeCloseTo(250 / 400, 9);
        expect(got?.at?.fv).toBeCloseTo(125 / 300, 9);
    });

    it("MAP-549: a pin past the edge is kept just inside the floor's own viewBox", () => {
        const far = oneLayerMap([pin('p', { world: [100, 0, 1] })]);
        const got = pinPlaceOf(
            {
                ...deps,
                mapOf: () => ({
                    ...far,
                    layers: [{ ...layer, landmarks: far.layers[0]?.landmarks ?? [] }],
                }),
            },
            { pinId: 'p', locationId: 'here' },
            () => false,
        );
        /* the camera puts it at u 10200, v 150 on a 400 x 300 floor: 14 units (3.5% of the width) in from the right edge */
        expect(got?.at?.fu).toBeCloseTo(386 / 400, 9);
        expect(got?.at?.fv).toBeCloseTo(0.5, 9);
    });

    it('MAP-549: a pin behind the camera gets the picture with no spot', () => {
        const behind = oneLayerMap([pin('p', { world: [1, 1, -3] })]);
        const got = pinPlaceOf(
            {
                ...deps,
                mapOf: () => ({
                    ...behind,
                    layers: [{ ...layer, landmarks: behind.layers[0]?.landmarks ?? [] }],
                }),
            },
            { pinId: 'p', locationId: 'here' },
            () => false,
        );
        expect(got?.at).toBeNull();
    });
});

describe('MAP-550: distances and the nudge stay in the game units', () => {
    it("MAP-550: a nudge's waypoint is the pin's own world point on a camera floor", () => {
        const found = findPinOnMap({ ...place, layers: [layer] }, lm => lm.id === 'p');
        expect(found).not.toBeNull();
        if (!found) return;
        expect(nudgeTrail(found).waypoints[0]?.world).toEqual([10, 5, 20]);
    });
});
