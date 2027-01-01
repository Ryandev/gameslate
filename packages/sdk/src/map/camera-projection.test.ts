import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findMapPointToWorld, mapPointToWorld, worldToMapPoint } from '../logic.js';
import { MapLayerSchema, type MapLayer } from '../registry-schema.js';
import {
    findCameraGroundPoint,
    findCameraHeadingDeg,
    findCameraPoint,
} from './camera-projection.js';

/* A hand-made camera at the origin looking down +z: u = 100 x / z + 200, v = -100 y / z + 150. */
const CAMERA: NonNullable<MapLayer['camera']> = [100, 0, 200, 0, 0, -100, 150, 0, 0, 0, 1, 0];

const lm = (id: string) => ({ id, label: id, world: [0, 0, 0] as [number, number, number] });
const flatLayer: MapLayer = {
    id: 'f',
    name: 'f',
    priority: 0,
    rooms: [],
    svg: 'f.svg',
    affine: [1, 0, 0, 0, 1, 0],
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: [lm('a'), lm('b'), lm('c')],
};
const cameraLayer: MapLayer = { ...flatLayer, camera: CAMERA };

describe('MAP-544: a floor with a camera is placed by it', () => {
    it('MAP-544: a world point lands on the pixel the camera gives it', () => {
        const p = worldToMapPoint(cameraLayer, { x: 10, y: 5, z: 20, headingDeg: 0 });
        expect(p.u).toBeCloseTo(250, 9);
        expect(p.v).toBeCloseTo(125, 9);
    });

    it('MAP-544: a layer without a camera places a point as the affine does', () => {
        const flat = worldToMapPoint(flatLayer, { x: 10, y: 5, z: 20, headingDeg: 90 });
        expect(flat).toEqual({ u: 10, v: 20, screenHeadingDeg: 90 });
        expect(Object.keys(flat)).toEqual(['u', 'v', 'screenHeadingDeg']);
        expect(findMapPointToWorld(flatLayer, 3, 4, 7)).toEqual(
            mapPointToWorld(flatLayer, 3, 4, 7),
        );
    });

    it('MAP-544: the schema takes twelve finite numbers, or none, and no other count', () => {
        expect(MapLayerSchema.safeParse(cameraLayer).success).toBe(true);
        expect(MapLayerSchema.safeParse(flatLayer).success).toBe(true);
        expect(MapLayerSchema.safeParse({ ...cameraLayer, camera: [1, 2, 3] }).success).toBe(false);
        const infinite = [...CAMERA];
        infinite[3] = Number.POSITIVE_INFINITY;
        expect(MapLayerSchema.safeParse({ ...cameraLayer, camera: infinite }).success).toBe(false);
    });
});

describe('MAP-545: the heading is the direction on the picture', () => {
    it('MAP-545: facing +x on a floor looking down +z points along +u', () => {
        const p = worldToMapPoint(cameraLayer, { x: 10, y: 5, z: 20, headingDeg: 90 });
        expect(p.screenHeadingDeg).toBeCloseTo(90, 9);
    });

    it('MAP-545: facing +z (away from the camera) points up the picture, at any distance', () => {
        const heading = (z: number) =>
            findCameraHeadingDeg(cameraLayer, CAMERA, { x: 0, y: -2, z }, 180);
        /* on the identity affine 180 degrees is +z; going away the point rises to the horizon */
        expect(heading(5)).toBeCloseTo(0, 6);
        expect(heading(500)).toBeCloseTo(0, 6);
    });

    it('MAP-545: it follows headingSign and headingOffsetDeg', () => {
        const turned: MapLayer = { ...cameraLayer, headingSign: -1, headingOffsetDeg: 180 };
        /* -1 * 90 + 180 = 90 */
        const p = worldToMapPoint(turned, { x: 10, y: 5, z: 20, headingDeg: 90 });
        expect(p.screenHeadingDeg).toBeCloseTo(90, 9);
    });
});

describe('MAP-545: the heading on a turned, scaled affine and a camera that is not axis-aligned', () => {
    /* u = 2x + z + 5, v = -x + 3z + 7: not symmetric, so b and c cannot be swapped unseen */
    const AFFINE: MapLayer['affine'] = [2, 1, 5, -1, 3, 7];
    /* a tilted, turned camera: every entry of the three rows is used */
    const TILTED: NonNullable<MapLayer['camera']> = [
        120, 30, -20, 260, -15, -90, 40, 180, 0.02, 0.05, 0.9, 3,
    ];
    const layer: MapLayer = {
        ...flatLayer,
        affine: AFFINE,
        headingSign: -1,
        headingOffsetDeg: 30,
        camera: TILTED,
    };

    /* the picture's place, written out here from the matrix, not taken from the code under test */
    const picture = (x: number, y: number, z: number) => {
        const [p0, p1, p2, p3, q0, q1, q2, q3, w0, w1, w2, w3] = TILTED;
        const w = w0 * x + w1 * y + w2 * z + w3;
        return { u: (p0 * x + p1 * y + p2 * z + p3) / w, v: (q0 * x + q1 * y + q2 * z + q3) / w };
    };
    /* the facing on the top-down affine (clockwise from up), taken back to world by its inverse */
    const worldStep = (facingDeg: number) => {
        const [a, b, , c, d] = AFFINE;
        const [fu, fv] = [
            Math.sin((facingDeg * Math.PI) / 180),
            -Math.cos((facingDeg * Math.PI) / 180),
        ];
        const det = a * d - b * c;
        return { dx: (d * fu - b * fv) / det, dz: (-c * fu + a * fv) / det };
    };
    const EPS = 1e-4;
    const expected = (x: number, y: number, z: number, headingDeg: number) => {
        const { dx, dz } = worldStep(-headingDeg + 30);
        const ahead = picture(x + EPS * dx, y, z + EPS * dz);
        const behind = picture(x - EPS * dx, y, z - EPS * dz);
        const deg = (Math.atan2(ahead.u - behind.u, -(ahead.v - behind.v)) * 180) / Math.PI;
        return ((deg % 360) + 360) % 360;
    };
    const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

    it.each([
        [7, 3, 12, 50],
        [7, 3, 12, 200],
        [-9, 1, 25, 310],
        [30, -4, 8, 123],
        [4, 0, 60, 0],
    ])('at (%d, %d, %d) facing %d it is the difference of two projected points', (x, y, z, h) => {
        const got = worldToMapPoint(layer, { x, y, z, headingDeg: h }).screenHeadingDeg;
        expect(apart(got, expected(x, y, z, h))).toBeLessThan(0.01);
    });

    it('the headings differ from what the top-down affine alone would draw', () => {
        const p = worldToMapPoint(layer, { x: 7, y: 3, z: 12, headingDeg: 50 });
        expect(apart(p.screenHeadingDeg, 340)).toBeGreaterThan(1);
    });
});

describe('MAP-546: a tap is the line through the pixel meeting y = fallbackY', () => {
    it('MAP-546: it inverts the projection to within 1e-6', () => {
        const p = findCameraPoint(CAMERA, 12.5, 3, 40);
        expect(p).toBeDefined();
        const hit = findMapPointToWorld(cameraLayer, p?.u ?? 0, p?.v ?? 0, 3);
        expect(hit?.[0]).toBeCloseTo(12.5, 6);
        expect(hit?.[1]).toBe(3);
        expect(hit?.[2]).toBeCloseTo(40, 6);
    });

    it('MAP-546: a pixel above the horizon never meets a plane below the camera: nothing', () => {
        expect(findCameraGroundPoint(CAMERA, 200, 100, -5)).toBeUndefined();
        expect(findMapPointToWorld(cameraLayer, 200, 100, -5)).toBeUndefined();
        expect(findMapPointToWorld(cameraLayer, 200, 200, -5)).toBeDefined();
    });

    it('MAP-549: a point behind the camera has no place', () => {
        expect(findCameraPoint(CAMERA, 1, 1, -3)).toBeUndefined();
        const p = worldToMapPoint(cameraLayer, { x: 1, y: 1, z: -3, headingDeg: 0 });
        expect(p.behindCamera).toBe(true);
        expect(Number.isNaN(p.u)).toBe(true);
    });
});

describe('MAP-551: the sdk change note', () => {
    it('MAP-551: names camera, and what an older core does with it', () => {
        /* publishing moves a change's note from changes/ into the README's Versions */
        const waiting = new URL('../../changes/floor-camera.md', import.meta.url);
        const published = new URL('../../README.md', import.meta.url);
        const note = readFileSync(existsSync(waiting) ? waiting : published, 'utf8');
        expect(note).toContain('`camera`');
        expect(note).toContain('draws the floor by `affine`');
    });
});
