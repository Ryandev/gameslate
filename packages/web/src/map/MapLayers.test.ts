import type { MapLayer, MapTrail } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { baseMapKind } from './base-map-kind.js';
import { nudgeHighlightFor, routeWaypointsFor } from './MapLayers.js';

/* identity affine: world (x, z) = map (u, v) */
const layer = {
    id: 'l0',
    name: 'Ground',
    affine: [1, 0, 0, 0, 1, 0],
    headingSign: 1,
    headingOffsetDeg: 0,
} as unknown as MapLayer;
const view = { layer, vbW: 100, vbH: 100, angles: { yawDeg: 0, pitchDeg: 90 } };
const stop = (x: number, z: number, label = 'Stop') => ({
    world: [x, 0, z] as [number, number, number],
    label,
});
const trail = (nudgeOnly: boolean, ...wps: ReturnType<typeof stop>[]): MapTrail => ({
    label: 'r',
    nudgeOnly,
    waypoints: wps,
});
const room = (x0: number, y0: number, x1: number, y1: number) => ({
    pointsAttr: `${x0},${y0} ${x1},${y0} ${x1},${y1} ${x0},${y1}`,
    pts: [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ] as Array<[number, number]>,
});

describe('nudgeHighlightFor', () => {
    const small = room(10, 10, 30, 30);
    const big = room(0, 0, 90, 90);
    it('highlights the small room holding the target', () => {
        expect(nudgeHighlightFor(trail(true, stop(20, 20)), view, [small, big], false)?.kind).toBe(
            'polygon',
        );
    });
    it('a room over 28% of the map, a tilted map or a single room gives a ring instead', () => {
        expect(nudgeHighlightFor(trail(true, stop(50, 50)), view, [small, big], false)).toEqual({
            kind: 'zone',
            u: 50,
            v: 50,
        });
        expect(nudgeHighlightFor(trail(true, stop(20, 20)), view, [small, big], true)?.kind).toBe(
            'zone',
        );
        expect(nudgeHighlightFor(trail(true, stop(20, 20)), view, [small], false)?.kind).toBe(
            'zone',
        );
    });
    it('only for a nudge', () => {
        expect(nudgeHighlightFor(trail(false, stop(20, 20)), view, [small, big], false)).toBeNull();
        expect(nudgeHighlightFor(null, view, [], false)).toBeNull();
    });
});

describe('routeWaypointsFor', () => {
    it('numbers the stops after Start; the last is the destination', () => {
        expect(
            routeWaypointsFor(trail(false, stop(0, 0, 'Start'), stop(10, 10), stop(20, 30)), view),
        ).toEqual([
            { index: 1, isDestination: false, u: 10, v: 10 },
            { index: 2, isDestination: true, u: 20, v: 30 },
        ]);
    });
    it('a nudge has no numbered stops', () => {
        expect(routeWaypointsFor(trail(true, stop(10, 10)), view)).toEqual([]);
    });
});

describe('baseMapKind', () => {
    const base = {
        hasMesh: false,
        tilted: false,
        showRendered: false,
        pitchDeg: 90,
        hasRenderedUrl: false,
        hasVector: false,
    };
    it.each([
        ['tilted with a mesh', { hasMesh: true, tilted: true }, 'mesh'],
        [
            '3D view below flat with a mesh',
            { hasMesh: true, showRendered: true, pitchDeg: 60 },
            'mesh',
        ],
        ['rendered image', { showRendered: true, hasRenderedUrl: true }, 'rendered'],
        [
            'MAP-614: a floor with close pictures, nothing held back, plan loaded: the render through its cells',
            { showRendered: true, hasRenderedUrl: true, hasVector: true, hasCloseUp: true },
            'rendered-cells',
        ],
        [
            'MAP-614: ... its plan not yet loaded: the plain render meanwhile',
            { showRendered: true, hasRenderedUrl: true, hasCloseUp: true },
            'rendered',
        ],
        [
            'MAP-614: ... tilted with a mesh: still the mesh',
            {
                hasMesh: true,
                tilted: true,
                showRendered: true,
                hasRenderedUrl: true,
                hasVector: true,
                hasCloseUp: true,
            },
            'mesh',
        ],
        [
            'flat, a mesh but no rendered image (Doom)',
            { hasMesh: true, showRendered: true, hasVector: true },
            'mesh',
        ],
        ['flat with a mesh, textured view off', { hasMesh: true, hasVector: true }, 'vector'],
        ['vector plan', { hasVector: true }, 'vector'],
        ['plain SVG', {}, 'raw'],
        [
            'MAP-27: a layer hiding cells, rendered image on: the render cut to its cells',
            { hidesCells: true, showRendered: true, hasRenderedUrl: true, hasVector: true },
            'rendered-cells',
        ],
        [
            'MAP-27: a layer hiding cells, rendered image on, its plan not loaded: nothing',
            { hidesCells: true, showRendered: true, hasRenderedUrl: true },
            'none',
        ],
        [
            'MAP-27: a layer hiding cells, rendered image off: the vector plan',
            { hidesCells: true, hasRenderedUrl: true, hasVector: true },
            'vector',
        ],
        [
            'MAP-27: a layer hiding cells, turned, rendered image on: the vector plan',
            {
                hidesCells: true,
                tilted: true,
                showRendered: true,
                hasRenderedUrl: true,
                hasVector: true,
            },
            'vector',
        ],
        [
            'MAP-19: a layer hiding cells, tilted with a mesh',
            { hidesCells: true, hasMesh: true, tilted: true, hasVector: true },
            'vector',
        ],
        [
            'MAP-97: a layer hiding cells, tilted with a mesh naming cells: the mesh',
            { hidesCells: true, meshCells: true, hasMesh: true, tilted: true, hasVector: true },
            'mesh',
        ],
        [
            'MAP-97: the same, its plan not loaded: the mesh needs no plan',
            { hidesCells: true, meshCells: true, hasMesh: true, tilted: true },
            'mesh',
        ],
        [
            'MAP-97: a layer hiding cells, the mesh not yet read: the vector plan',
            { hidesCells: true, meshCells: null, hasMesh: true, tilted: true, hasVector: true },
            'vector',
        ],
        [
            'MAP-97: a layer hiding cells, flat with a mesh naming cells and a render: the render cut to its cells',
            {
                hidesCells: true,
                meshCells: true,
                hasMesh: true,
                showRendered: true,
                hasRenderedUrl: true,
                hasVector: true,
            },
            'rendered-cells',
        ],
        [
            'MAP-97: a layer hiding cells, the 3D view with a mesh naming cells',
            {
                hidesCells: true,
                meshCells: true,
                hasMesh: true,
                showRendered: true,
                pitchDeg: 60,
                hasVector: true,
            },
            'mesh',
        ],
        [
            'MAP-97: a mesh naming no cells is never drawn for a layer hiding cells',
            { hidesCells: true, meshCells: false, hasMesh: true, tilted: true, hasVector: true },
            'vector',
        ],
        [
            'MAP-19: a layer hiding cells, its plan not loaded: nothing',
            { hidesCells: true },
            'none',
        ],
    ] as const)('%s', (_name, over, kind) => {
        expect(baseMapKind({ ...base, ...over })).toBe(kind);
    });
});
