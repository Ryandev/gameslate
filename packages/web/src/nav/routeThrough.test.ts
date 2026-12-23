import { describe, expect, it } from 'vitest';
import type { NavGraph, NavLink } from '@gameslate/sdk';
import { NavMap, type Spot } from './navMap.js';
import { nextTurn, routeThrough, startingAt } from './routeThrough.js';

const square = ([x0, z0, x1, z1]: [number, number, number, number], floor: number) => ({
    floor,
    loops: [[x0, z0, x1, z0, x1, z1, x0, z1]],
});
/* Two floors over the same 100-square room; stairs at x=80 go up, at x=20 come down. */
const floor = (y: number, link: NavLink): NavGraph => ({
    schemaVersion: 1,
    areas: [square([0, 0, 100, 100], y)],
    links: [link],
});
const SCALE = { unitsPerMeter: 32 };
const nav = new NavMap(
    {
        f1: floor(0, { from: 0, to: 0, a: [80, 40], b: [80, 60], kind: 'walk', toLayer: 'f2' }),
        f2: floor(100, { from: 0, to: 0, a: [20, 40], b: [20, 60], kind: 'walk', toLayer: 'f1' }),
    },
    SCALE,
);
const at = (x: number, layer: string, y = 0): Spot => ({ layer, world: [x, y, 50] });
const always = () => true;

describe('routeThrough', () => {
    it('MAP-13: joins the stops into one leg per stay on a floor, with every floor change', () => {
        const route = routeThrough(nav, always, [at(50, 'f1'), at(50, 'f2', 100), at(60, 'f1')]);
        expect(route?.legs.map(l => [l.layer, l.points.map(p => p[0])])).toEqual([
            ['f1', [50, 80]],
            ['f2', [80, 50, 20]],
            ['f1', [20, 60]],
        ]);
        expect(route?.floorChanges.map(c => `${c.from}>${c.to} ${c.direction}`)).toEqual([
            'f1>f2 up',
            'f2>f1 down',
        ]);
        expect(route?.length).toBe(30 + 30 + 30 + 40);
    });

    it('goes straight, drawn on both floors, between floors the graphs do not join', () => {
        const apart = new NavMap(
            {
                f1: { schemaVersion: 1, areas: [square([0, 0, 100, 100], 0)], links: [] },
                f2: { schemaVersion: 1, areas: [square([0, 0, 100, 100], 100)], links: [] },
            },
            SCALE,
        );
        const route = routeThrough(apart, always, [at(50, 'f1'), at(20, 'f2', 100)]);
        expect(route?.legs.map(l => [l.layer, l.points.map(p => p[0])])).toEqual([
            ['f1', [50, 20]],
            ['f2', [50, 20]],
        ]);
        expect(route?.length).toBe(30);
        expect(route?.floorChanges).toEqual([]);
    });

    it('goes straight, on the floor it starts from, to a stop off the walk graphs', () => {
        const route = routeThrough(nav, always, [at(50, 'f1'), at(500, 'f1')]);
        expect(route?.legs).toEqual([
            {
                layer: 'f1',
                points: [
                    [50, 0, 50],
                    [500, 0, 50],
                ],
            },
        ]);
    });

    it('starts at the player between re-plans, and turns next where the floor changes', () => {
        const route = routeThrough(nav, always, [at(50, 'f1'), at(50, 'f2', 100)]);
        if (!route) throw new Error('no route');
        const moved = startingAt(route, [70, 0, 50]);
        expect(moved.legs[0]?.points[0]).toEqual([70, 0, 50]);
        expect(nextTurn(moved)).toEqual([80, 0, 50]);
        const atStairs = routeThrough(nav, always, [at(80, 'f1'), at(80, 'f2', 100)]);
        expect(atStairs?.legs.map(l => l.points.length)).toEqual([2, 2]);
    });
});
