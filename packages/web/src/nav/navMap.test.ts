import { describe, expect, it } from 'vitest';
import type { NavGraph, NavLink } from '@mabelguide/sdk';
import { NavMap, type Route, type Spot } from './navMap.js';

const square = ([x0, z0, x1, z1]: [number, number, number, number], floor = 0) => ({
    floor,
    loops: [[x0, z0, x1, z0, x1, z1, x0, z1]],
});
const link = (
    [from, to]: [number, number],
    a: [number, number],
    b: [number, number],
    extra: Partial<NavLink> = {},
): NavLink => ({
    from,
    to,
    a,
    b,
    kind: 'walk',
    ...extra,
});
const both = ([x, y]: [number, number], a: [number, number], b: [number, number]) => [
    link([x, y], a, b),
    link([y, x], a, b),
];

/* An L: A (west), B (east of A), C (north of B). A↔B through x=100, B↔C through z=100. */
const L: NavGraph = {
    schemaVersion: 1,
    areas: [square([0, 0, 100, 100]), square([100, 0, 200, 100]), square([100, 100, 200, 200], 32)],
    links: [...both([0, 1], [100, 0], [100, 100]), ...both([1, 2], [100, 100], [200, 100])],
};
const always = () => true;
const round = (pts: number[][]) => pts.map(p => p.map(n => Math.round(n)));
/* One floor's graph, as the routing sees a place with a single floor. */
const one = (g: NavGraph) => new NavMap({ f1: g });
const at = ([x, z]: [number, number], layer = 'f1', y = 0): Spot => ({ layer, world: [x, y, z] });
const points = (r: Route | null) => r?.legs.flatMap(l => l.points) ?? [];

describe('NavMap', () => {
    it('finds which area a point is in', () => {
        const nav = one(L);
        expect([
            nav.areaAt('f1', 50, 50),
            nav.areaAt('f1', 150, 50),
            nav.areaAt('f1', 150, 150),
            nav.areaAt('f1', 50, 150),
        ]).toEqual([0, 1, 2, null]);
    });

    it('bends round both corners, a player-width off the walls, at each floor height', () => {
        const route = one(L).plan(at([20, 80]), at([180, 180]), always);
        expect(round(points(route))).toEqual([
            [20, 0, 80],
            [100, 0, 84],
            [116, 32, 100],
            [180, 32, 180],
        ]);
        expect(route?.length).toBeGreaterThan(Math.hypot(160, 100));
        expect(route?.needs).toEqual([]);
    });

    it('goes straight when nothing is in the way', () => {
        expect(round(points(one(L).plan(at([20, 20]), at([80, 60]), always)))).toEqual([
            [20, 0, 20],
            [80, 0, 60],
        ]);
    });

    it("routes through a locked door only with the key, and says what's missing otherwise", () => {
        const locked: NavGraph = {
            ...L,
            links: [
                ...both([0, 1], [100, 0], [100, 100]).map(l => ({
                    ...l,
                    kind: 'door' as const,
                    requires: { has: 'blue_keycard' },
                    requiresLabel: 'the blue key',
                })),
            ],
        };
        const noKey = (l: NavLink) => !l.requires;
        const route = one(locked).plan(at([50, 50]), at([150, 50]), noKey);
        expect(route?.needs).toEqual(['the blue key']);
        expect(one(locked).plan(at([50, 50]), at([150, 50]), always)?.needs).toEqual([]);
    });

    it('never routes back up a one-way drop', () => {
        const drop: NavGraph = {
            ...L,
            links: [link([1, 0], [100, 0], [100, 100], { kind: 'drop' })],
        };
        expect(one(drop).plan(at([150, 50]), at([50, 50]), always)).not.toBeNull();
        expect(one(drop).plan(at([50, 50]), at([150, 50]), always)).toBeNull();
    });

    it('takes a teleporter, jumping to its destination', () => {
        const tele: NavGraph = {
            ...L,
            links: [link([0, 2], [10, 10], [10, 30], { kind: 'teleport', dest: [150, 190] })],
        };
        const pts = round(points(one(tele).plan(at([50, 50]), at([150, 150]), always)));
        expect(pts[1]).toEqual([10, 0, 20]);
        expect(pts[2]).toEqual([150, 32, 190]);
        expect(pts.at(-1)).toEqual([150, 32, 150]);
    });

    it('prefers a longer way round over a damaging floor', () => {
        /* A row: 0 → 1 (hazard) → 2, or 0 → 3 → 4 → 2 round the top. */
        const g: NavGraph = {
            schemaVersion: 1,
            areas: [
                square([0, 0, 100, 100]),
                { ...square([100, 0, 200, 100]), costFactor: 4 },
                square([200, 0, 300, 100]),
                square([0, 100, 100, 200]),
                square([100, 100, 300, 200]),
            ],
            links: [
                ...both([0, 1], [100, 0], [100, 100]),
                ...both([1, 2], [200, 0], [200, 100]),
                ...both([0, 3], [0, 100], [100, 100]),
                ...both([3, 4], [100, 100], [100, 200]),
                ...both([4, 2], [200, 100], [300, 100]),
            ],
        };
        const pts = points(one(g).plan(at([50, 50]), at([250, 50]), always));
        expect(pts.some(p => p[2] > 100)).toBe(true);
    });
});

/*
 * Floors stacked over the same ground, each a west room (x 0..100) and an east room (100..200)
 * joined at x=100. Stairs climb from each floor's east room to the next floor's east room; on
 * floor 1 a door locked by a small key leads straight up from the west room.
 */
const floorGraph = (y: number, up: NavLink[]): NavGraph => ({
    schemaVersion: 1,
    areas: [square([0, 0, 100, 100], y), square([100, 0, 200, 100], y)],
    links: [...both([0, 1], [100, 0], [100, 100]), ...up],
});
const stairs = (toLayer: string, from: number, to: number): NavLink =>
    link([from, to], [180, 40], [180, 60], { toLayer, dest: [140, 50] });
const smallKeyDoor = (toLayer: string): NavLink =>
    link([0, 0], [10, 40], [10, 60], {
        kind: 'door',
        toLayer,
        requires: { has: 'small_key' },
        requiresLabel: 'a small key',
    });
const stairsDown = (toLayer: string): NavLink =>
    link([1, 1], [140, 40], [140, 60], { toLayer, dest: [180, 50] });
const twoFloors = (withStairs = true): Record<string, NavGraph> => ({
    f1: floorGraph(0, [smallKeyDoor('f2'), ...(withStairs ? [stairs('f2', 1, 1)] : [])]),
    f2: floorGraph(200, [stairsDown('f1')]),
});
const noKey = (l: NavLink) => !l.requires;

describe('NavMap across floors', () => {
    it('MAP-12: climbs the stairs to a spot on the floor above, each leg on its own floor', () => {
        const route = new NavMap(twoFloors()).plan(at([150, 50]), at([60, 50], 'f2'), noKey);
        expect(route?.legs.map(l => l.layer)).toEqual(['f1', 'f2']);
        expect(round(route?.legs[0]?.points ?? [])).toEqual([
            [150, 0, 50],
            [180, 0, 50],
        ]);
        expect(round(route?.legs[1]?.points ?? [])).toEqual([
            [140, 200, 50],
            [60, 200, 50],
        ]);
        expect(route?.floorChanges).toEqual([
            {
                from: 'f1',
                at: [180, 0, 50],
                to: 'f2',
                arrive: [140, 200, 50],
                direction: 'up',
                needs: null,
            },
        ]);
        expect(route?.needs).toEqual([]);
    });

    it('MAP-12: takes the locked door up only with the small key, else the stairs', () => {
        const nav = new NavMap(twoFloors());
        const withKey = nav.plan(at([20, 50]), at([20, 50], 'f2'), always);
        expect(withKey?.floorChanges.map(c => c.at)).toEqual([[10, 0, 50]]);
        const without = nav.plan(at([20, 50]), at([20, 50], 'f2'), noKey);
        expect(without?.floorChanges.map(c => c.at)).toEqual([[180, 0, 50]]);
        expect(without?.needs).toEqual([]);
    });

    it('MAP-12: goes through a locked door between floors when it is the only way, saying what it needs', () => {
        const route = new NavMap(twoFloors(false)).plan(at([150, 50]), at([60, 50], 'f2'), noKey);
        expect(route?.needs).toEqual(['a small key']);
        expect(route?.floorChanges).toMatchObject([
            { from: 'f1', to: 'f2', at: [10, 0, 50], needs: 'a small key' },
        ]);
    });

    it('MAP-12: changes floor twice to reach the top floor, and twice back down', () => {
        const three: Record<string, NavGraph> = {
            f1: floorGraph(0, [stairs('f2', 1, 1)]),
            f2: floorGraph(200, [
                stairsDown('f1'),
                link([0, 0], [20, 40], [20, 60], { toLayer: 'f3', dest: [60, 50] }),
            ]),
            f3: floorGraph(400, [
                link([0, 0], [60, 40], [60, 60], { toLayer: 'f2', dest: [20, 50] }),
            ]),
        };
        const nav = new NavMap(three);
        const up = nav.plan(at([150, 50]), at([180, 50], 'f3', 400), always);
        expect(up?.legs.map(l => l.layer)).toEqual(['f1', 'f2', 'f3']);
        expect(up?.floorChanges.map(c => [c.from, c.to, c.direction])).toEqual([
            ['f1', 'f2', 'up'],
            ['f2', 'f3', 'up'],
        ]);
        const down = nav.plan(at([180, 50], 'f3', 400), at([20, 50]), always);
        expect(down?.floorChanges.map(c => [c.from, c.to, c.direction])).toEqual([
            ['f3', 'f2', 'down'],
            ['f2', 'f1', 'down'],
        ]);
        expect(down?.legs.at(-1)?.points.every(p => p[1] === 0)).toBe(true);
    });

    it('arrives at the opening itself through a door between floors with no landing given', () => {
        const flat: Record<string, NavGraph> = {
            f1: floorGraph(0, [
                link([1, 0], [200, 40], [200, 60], { kind: 'door', toLayer: 'f2' }),
            ]),
            f2: floorGraph(0, []),
        };
        const route = new NavMap(flat).plan(at([150, 50]), at([50, 50], 'f2'), always);
        expect(route?.floorChanges).toMatchObject([{ arrive: [200, 0, 50], direction: 'level' }]);
        expect(round(route?.legs[1]?.points ?? [])[0]).toEqual([200, 0, 50]);
    });

    it('tells apart areas stacked on one floor by height', () => {
        const ledge: NavGraph = {
            schemaVersion: 1,
            areas: [square([0, 0, 100, 100], 0), square([0, 0, 100, 100], 120)],
            links: [],
        };
        const nav = new NavMap({ f1: ledge });
        expect([nav.areaAt('f1', 50, 50, 5), nav.areaAt('f1', 50, 50, 118)]).toEqual([0, 1]);
        expect(nav.layerAt([150, 210, 50])).toBeNull();
        expect(new NavMap(twoFloors()).layerAt([150, 210, 50])).toBe('f2');
    });

    it('MAP-14: refuses graphs whose link leads to a floor with no graph, naming both floors', () => {
        expect(() => new NavMap({ f1: floorGraph(0, [stairs('f9', 1, 0)]) })).toThrow(
            /floor "f1" link 2 leads to floor "f9"/,
        );
        expect(
            () => new NavMap({ ...twoFloors(), f1: floorGraph(0, [stairs('f2', 1, 7)]) }),
        ).toThrow(/area 7 of floor "f2"/);
    });
});
