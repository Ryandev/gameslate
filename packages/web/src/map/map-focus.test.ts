import { describe, expect, it } from 'vitest';
import type { CustomMapPin, MapLandmark, MapLayer, MapTrail } from '@mabelguide/sdk';
import {
    destinationLandmark,
    isSpotlit,
    routeDestination,
    spotlightFocus,
    waypointLayer,
} from './map-focus.js';

const pin = (id: string, extra: Partial<MapLandmark> = {}): MapLandmark => ({
    id,
    label: id,
    world: [1, 2, 3],
    ...extra,
});
const floor = (id: string, landmarks: MapLandmark[]): MapLayer =>
    ({
        id,
        name: id,
        rooms: [],
        affine: [1, 0, 0, 0, 1, 0],
        svg: '',
        landmarks,
    }) as unknown as MapLayer;
const trail = (nudgeOnly: boolean, ...ids: string[]): MapTrail => ({
    label: 'Route',
    nudgeOnly,
    waypoints: ids.map((landmarkId, i) => ({ label: `w${i}`, world: [i, 0, i], landmarkId })),
});

const ground = floor('ground', [
    pin('chest'),
    pin('ref_door'),
    pin('owl', { requiresObjective: 'o1' }),
]);
const upper = floor('upper', [pin('chest-up', { world: [9, 9, 9] })]);

describe('spotlightFocus', () => {
    it('finds the pin by id or objective, on whichever floor it is', () => {
        expect(
            spotlightFocus({ landmarkId: 'chest-up' }, ground, [ground, upper], { customPins: [] }),
        ).toEqual({
            world: [9, 9, 9],
            layer: upper,
        });
        expect(
            spotlightFocus({ objectiveId: 'o1' }, upper, [ground, upper], { customPins: [] })
                ?.layer,
        ).toBe(ground);
    });

    it('never targets calibration points, and finds personal notes', () => {
        expect(
            spotlightFocus({ landmarkId: 'ref_door' }, ground, [ground], { customPins: [] }),
        ).toBeNull();
        const note = { id: 'n1', layerId: 'upper', world: [5, 5, 5] } as CustomMapPin;
        expect(
            spotlightFocus({ landmarkId: 'n1' }, ground, [ground, upper], { customPins: [note] }),
        ).toEqual({
            world: [5, 5, 5],
            layer: upper,
        });
    });
});

describe('trail lookups', () => {
    it('a route has a destination; a nudge or an empty trail does not', () => {
        expect(routeDestination(trail(false, 'chest', 'owl'))?.landmarkId).toBe('owl');
        expect(routeDestination(trail(true, 'chest'))).toBeNull();
        expect(routeDestination(trail(false))).toBeNull();
    });

    it("a waypoint's floor falls back to the shown floor", () => {
        const wp = { label: 'x', world: [0, 0, 0] as [number, number, number] };
        expect(waypointLayer({ ...wp, layerId: 'upper' }, [ground, upper], ground)).toBe(upper);
        expect(waypointLayer({ ...wp, layerId: 'gone' }, [ground, upper], ground)).toBe(ground);
        expect(waypointLayer(wp, [ground, upper], upper)).toBe(upper);
    });

    it('places a waypoint that names no floor on the one whose walk graph holds it (MAP-13)', () => {
        const wp = { label: 'x', world: [0, 0, 0] as [number, number, number] };
        const nav = (layer: string | null) => ({ layerAt: () => layer });
        expect(waypointLayer(wp, [ground, upper], ground, nav('upper'))).toBe(upper);
        expect(waypointLayer(wp, [ground, upper], ground, nav(null))).toBe(ground);
        expect(
            waypointLayer({ ...wp, layerId: 'ground' }, [ground, upper], upper, nav('upper')),
        ).toBe(ground);
    });

    it('finds the pin a trail ends at on the shown floor', () => {
        expect(destinationLandmark(trail(true, 'owl'), ground)?.id).toBe('owl');
        expect(destinationLandmark(trail(true, 'owl'), upper)).toBeNull();
    });
});

describe('isSpotlit', () => {
    it('is the spotlight target or a stop on a followed route, not a nudge', () => {
        expect(
            isSpotlit(pin('chest'), 'f1', {
                target: { landmarkId: 'chest' },
                trail: null,
                isHidden: () => false,
            }),
        ).toBe(true);
        expect(
            isSpotlit(pin('owl', { requiresObjective: 'o1' }), 'f1', {
                target: { objectiveId: 'o1' },
                trail: null,
                isHidden: () => false,
            }),
        ).toBe(true);
        expect(
            isSpotlit(pin('chest'), 'f1', {
                target: null,
                trail: trail(false, 'chest'),
                isHidden: () => false,
            }),
        ).toBe(true);
        expect(
            isSpotlit(pin('chest'), 'f1', {
                target: null,
                trail: trail(true, 'chest'),
                isHidden: () => false,
            }),
        ).toBe(false);
    });
});
