import { describe, expect, it } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import {
    floorTransition,
    floorTransitionIn,
    heldView,
    outgoingTransform,
    recentreIfOffFloor,
} from './floorTransition.js';

const VB: [number, number] = [1000, 800];

/* the tests only read the affine and the landmarks' places */
const floor = (
    id: string,
    affine: MapLayer['affine'],
    spots: [number, number][] = [],
    heights?: [number, number] | null,
): MapLayer => ({
    id,
    name: id,
    priority: 0,
    rooms: [],
    svg: `${id}.svg`,
    affine,
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: spots.map(([x, z], i) => ({ id: `${id}-${i}`, label: 'l', world: [x, 0, z] })),
    /* a is the lower floor, b the one above it */
    ...(heights === null ? {} : { yRange: heights ?? (id === 'a' ? [0, 10] : [10, 20]) }),
});

/* world 0..1000 x 0..800 lands on the whole drawing */
const FRAME: MapLayer['affine'] = [1, 0, 0, 0, 1, 0];

describe('floorTransition', () => {
    it('MAP-333: floors drawn in one frame are the same', () => {
        expect(floorTransition(floor('a', FRAME), floor('b', [...FRAME]), VB)).toEqual({
            kind: 'same',
        });
    });

    it('MAP-333: a tiny difference in the numbers is still the same frame', () => {
        const near: MapLayer['affine'] = [1.0000001, 0, 0.0000001, 0, 1, 0];
        expect(floorTransition(floor('a', FRAME), floor('b', near), VB).kind).toBe('same');
    });

    it('MAP-334: the same orientation at another scale and place is married up', () => {
        const to: MapLayer['affine'] = [2, 0, -100, 0, 2, -50];
        const t = floorTransition(floor('a', [1, 0, 0, 0, 1, 0]), floor('b', to), [1000, 800]);
        expect(t.kind).toBe('marry');
    });

    it('MAP-336: separate rooms that overlap but are not stacked are apart (a grotto’s holes)', () => {
        const to: MapLayer['affine'] = [2, 0, -100, 0, 2, -50];
        const [a, b] = [floor('a', FRAME, [], [0, 10]), floor('b', to, [], [5, 15])];
        expect(floorTransition(a, b, VB).kind).toBe('apart');
        expect(
            floorTransition(floor('a', FRAME, [], null), floor('b', to, [], null), VB).kind,
        ).toBe('apart');
    });

    it('MAP-336: floors turned against each other change as today', () => {
        const turned: MapLayer['affine'] = [0, -1, 800, 1, 0, 0];
        expect(floorTransition(floor('a', FRAME), floor('b', turned), VB).kind).toBe('apart');
    });

    it('MAP-336: floors mirrored against each other change as today', () => {
        const mirrored: MapLayer['affine'] = [-1, 0, 1000, 0, 1, 0];
        expect(floorTransition(floor('a', FRAME), floor('b', mirrored), VB).kind).toBe('apart');
    });

    it('MAP-336: floors that cover other parts of the world change as today', () => {
        const away: MapLayer['affine'] = [1, 0, -5000, 0, 1, 0];
        expect(floorTransition(floor('a', FRAME), floor('b', away), VB).kind).toBe('apart');
    });

    it('MAP-336: a floor whose frame is not invertible changes as today', () => {
        const flat: MapLayer['affine'] = [0, 0, 0, 0, 0, 0];
        expect(floorTransition(floor('a', FRAME), floor('b', flat), VB).kind).toBe('apart');
    });
});

describe('heldView', () => {
    it('MAP-334: the point at the centre stays the same place in the world, at the scale it was seen', () => {
        const from = floor('a', [1, 0, 0, 0, 1, 0]);
        const to = floor('b', [2, 0, -100, 0, 2, -50]);
        /* world (300, 200) is (300, 200) on a and (500, 350) on b; b is twice as big */
        const held = heldView(from, to, { u: 300, v: 200, zoom: 3 });
        expect(held.u).toBeCloseTo(500);
        expect(held.v).toBeCloseTo(350);
        expect(held.zoom).toBeCloseTo(1.5);
    });
});

describe('outgoingTransform', () => {
    it('MAP-334: the old drawing is put where the new one has the same world', () => {
        const from = floor('a', [1, 0, 0, 0, 1, 0]);
        const to = floor('b', [2, 0, -100, 0, 2, -50]);
        /* u' = 2u - 100, v' = 2v - 50, on a 1000 x 800 drawing */
        expect(outgoingTransform(from, to, VB)).toBe(
            'translate(-10%, -6.25%) matrix(2, 0, 0, 2, 0, 0)',
        );
    });

    it('MAP-333: floors in one frame need no placing', () => {
        expect(outgoingTransform(floor('a', FRAME), floor('b', FRAME), VB)).toBeNull();
    });
});

describe('recentreIfOffFloor', () => {
    const to = floor('b', FRAME, [
        [100, 100],
        [300, 100],
        [200, 400],
    ]);

    it('MAP-337: a place within the floor’s drawn extent stays', () => {
        expect(recentreIfOffFloor(to, VB, { u: 200, v: 200 })).toBeNull();
    });

    it('MAP-337: a floor with no pins has no extent to go to', () => {
        expect(recentreIfOffFloor(floor('b', FRAME, []), VB, { u: 900, v: 700 })).toBeNull();
    });

    it('MAP-337: a place well outside it moves to the middle of the floor', () => {
        const moved = recentreIfOffFloor(to, VB, { u: 900, v: 700 });
        expect(moved).not.toBeNull();
        expect(moved?.u).toBeCloseTo(200);
        expect(moved?.v).toBeCloseTo(250);
    });
});

describe('MAP-500: floors of another canvas than the other are apart', () => {
    const f = [1, 0, 0, 0, 1, 0] as MapLayer['affine'];
    const [a, b] = [floor('a', f, [[1, 1]]), floor('b', f, [[1, 1]])];
    const place = { viewBox: [1000, 800] as [number, number] };
    it('floors of one canvas are as floorTransition says', () => {
        expect(floorTransitionIn(place, a, b).kind).toBe('same');
    });
    it('a floor with a canvas of its own is apart from one without, and from one of another', () => {
        const wide = { ...b, viewBox: [1600, 900] as [number, number] };
        expect(floorTransitionIn(place, a, wide).kind).toBe('apart');
        expect(floorTransitionIn(place, wide, a).kind).toBe('apart');
        const other = { ...a, viewBox: [1000, 500] as [number, number] };
        expect(floorTransitionIn(place, other, wide).kind).toBe('apart');
        expect(floorTransitionIn(place, { ...a, viewBox: [1600, 900] }, wide).kind).toBe('same');
    });
});
