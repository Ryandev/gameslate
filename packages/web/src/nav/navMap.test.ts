import { describe, expect, it } from 'vitest';
import type { NavGraph, NavLink } from '@gameslate/sdk';
import { NavMap } from './navMap.js';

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

describe('NavMap', () => {
    it('finds which area a point is in', () => {
        const nav = new NavMap(L);
        expect([
            nav.areaAt(50, 50),
            nav.areaAt(150, 50),
            nav.areaAt(150, 150),
            nav.areaAt(50, 150),
        ]).toEqual([0, 1, 2, null]);
    });

    it('bends round both corners, a player-width off the walls, at each floor height', () => {
        const route = new NavMap(L).plan([20, 80], [180, 180], always);
        expect(round(route?.points ?? [])).toEqual([
            [20, 0, 80],
            [100, 0, 84],
            [116, 32, 100],
            [180, 32, 180],
        ]);
        expect(route?.length).toBeGreaterThan(Math.hypot(160, 100));
        expect(route?.needs).toEqual([]);
    });

    it('goes straight when nothing is in the way', () => {
        expect(round(new NavMap(L).plan([20, 20], [80, 60], always)?.points ?? [])).toEqual([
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
        const route = new NavMap(locked).plan([50, 50], [150, 50], noKey);
        expect(route?.needs).toEqual(['the blue key']);
        expect(new NavMap(locked).plan([50, 50], [150, 50], always)?.needs).toEqual([]);
    });

    it('never routes back up a one-way drop', () => {
        const drop: NavGraph = {
            ...L,
            links: [link([1, 0], [100, 0], [100, 100], { kind: 'drop' })],
        };
        expect(new NavMap(drop).plan([150, 50], [50, 50], always)).not.toBeNull();
        expect(new NavMap(drop).plan([50, 50], [150, 50], always)).toBeNull();
    });

    it('takes a teleporter, jumping to its destination', () => {
        const tele: NavGraph = {
            ...L,
            links: [link([0, 2], [10, 10], [10, 30], { kind: 'teleport', dest: [150, 190] })],
        };
        const pts = round(new NavMap(tele).plan([50, 50], [150, 150], always)?.points ?? []);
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
        const pts = new NavMap(g).plan([50, 50], [250, 50], always)?.points ?? [];
        expect(pts.some(p => p[2] > 100)).toBe(true);
    });
});
