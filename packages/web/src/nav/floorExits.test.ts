import { describe, expect, it } from 'vitest';
import type { NavGraph, NavLink } from '@gameslate/sdk';
import {
    TAG_BOX,
    type ToScreen,
    floorExitLabel,
    directionByButtons,
    floorExitsToMark,
    mergeExits,
    unmarkedByRoute,
    type FloorExit,
} from './floorExits.js';
import type { FloorChange } from './navMap.js';
import { NavMap } from './navMap.js';

const square = (floor: number) => ({ floor, loops: [[0, 0, 100, 0, 100, 100, 0, 100]] });
const graph = (floor: number, links: NavLink[]): NavGraph => ({
    schemaVersion: 1,
    areas: [square(floor)],
    links,
});
const via = (x: number, extra: Partial<NavLink> & { toLayer: string }): NavLink => ({
    from: 0,
    to: 0,
    a: [x, 40],
    b: [x, 60],
    kind: 'door',
    ...extra,
});
const open = () => true;
const shut = () => false;

/* f1 (y 0) below f2 (y 10) below f3 (y 20); f2 has a hole to f1 */
const nav = new NavMap({
    f1: graph(0, [via(10, { toLayer: 'f2' })]),
    f2: graph(10, [
        via(10, { toLayer: 'f1' }),
        via(60, { toLayer: 'f1', kind: 'drop' }),
        via(80, { toLayer: 'f3', requires: { flag: 'key' }, requiresLabel: 'a small key' }),
    ]),
    f3: graph(20, []),
});

const exit = (x: number, over: Partial<FloorExit> = {}): FloorExit => ({
    from: 'f2',
    at: [x, 10, 50],
    to: 'f1',
    arrive: [x, 0, 50],
    direction: 'drop',
    needs: null,
    ...over,
});

describe('NavMap.exits', () => {
    it('MAP-312: lists each way off a floor, up or down by the two areas heights, a drop as a drop', () => {
        const got = nav.exits('f2', open).map(e => [e.to, e.direction, e.needs]);
        expect(got).toEqual([
            ['f1', 'down', null],
            ['f1', 'drop', null],
            ['f3', 'up', null],
        ]);
    });

    it('MAP-312: says what a way needs while its condition is not met', () => {
        expect(nav.exits('f2', shut).map(e => e.needs)).toEqual([null, null, 'a small key']);
    });

    it('MAP-313: marks a drop on the floor it falls from only', () => {
        expect(nav.exits('f1', open).map(e => e.direction)).toEqual(['up']);
        expect(nav.exits('f3', open)).toEqual([]);
    });
});

/* the screen at one pixel a unit: x across, z down */
const flat: ToScreen = p => [p[0], p[2]];
const W = TAG_BOX.width;
const H = TAG_BOX.height;

describe('mergeExits', () => {
    it('MAP-313: holes whose tags overlap, one chaining to the next, are one tag at their middle', () => {
        const merged = mergeExits([exit(0), exit(W * 0.9), exit(W * 1.8)], flat);
        expect(merged).toHaveLength(1);
        expect(merged[0]?.at).toEqual([W * 0.9, 10, 50]);
        expect(merged[0]?.arrive).toEqual([W * 0.9, 0, 50]);
    });

    it('MAP-313: tags that only touch stay two, a hair less than touching is one', () => {
        expect(mergeExits([exit(0), exit(W)], flat)).toHaveLength(2);
        expect(mergeExits([exit(0), exit(W - 0.001)], flat)).toHaveLength(1);
        const down = (z: number) => exit(0, { at: [0, 10, z] });
        expect(mergeExits([down(50), down(50 + H)], flat)).toHaveLength(2);
        expect(mergeExits([down(50), down(50 + H - 0.001)], flat)).toHaveLength(1);
    });

    it('MAP-313: what overlaps is read on the screen at this zoom: the same ways merge zoomed out and part zoomed in', () => {
        const at =
            (zoom: number): ToScreen =>
            p => [p[0] * zoom, p[2] * zoom];
        const row = [exit(0), exit(15), exit(30), exit(45), exit(60)];
        expect(mergeExits(row, at(1))).toHaveLength(1);
        expect(mergeExits(row, at(5)).length).toBeGreaterThan(1);
    });

    it.each([
        ['another floor', { to: 'f0' }],
        ['another direction', { direction: 'down' as const }],
        ['another need', { needs: 'a small key' }],
    ])('MAP-313: ways to %s stay apart', (_, over) => {
        expect(mergeExits([exit(0), exit(1, over)], flat)).toHaveLength(2);
    });
});

describe('unmarkedByRoute', () => {
    const change = (x: number, to = 'f1'): FloorChange => ({
        from: 'f2',
        at: [x, 10, 50],
        to,
        arrive: [x, 0, 50],
        direction: 'down',
        needs: null,
    });
    it('MAP-313: leaves out a way the route tag already marks, where their tags would overlap', () => {
        expect(unmarkedByRoute([exit(0)], [change(W - 0.001)], flat)).toEqual([]);
        expect(unmarkedByRoute([exit(0)], [change(W)], flat)).toHaveLength(1);
        expect(unmarkedByRoute([exit(0)], [change(0, 'f3')], flat)).toHaveLength(1);
    });

    it("MAP-313: a route using a long chain's end hole leaves the merged tag out, not only one near the middle", () => {
        const chain = mergeExits(
            [0, 1, 2, 3, 4].map(k => exit(k * W * 0.9)),
            flat,
        );
        expect(chain).toHaveLength(1);
        /* the middle is far from either end: past the reach of the merged position alone */
        expect(unmarkedByRoute(chain, [change(0)], flat)).toEqual([]);
        expect(unmarkedByRoute(chain, [change(4 * W * 0.9)], flat)).toEqual([]);
        expect(unmarkedByRoute(chain, [change(30 * W)], flat)).toHaveLength(1);
    });
});

describe('floorExitsToMark', () => {
    const ask = (over: Partial<Parameters<typeof floorExitsToMark>[0]> = {}) =>
        floorExitsToMark({
            nav,
            layerId: 'f2',
            canPass: open,
            drawn: ['f1', 'f2', 'f3'],
            order: ['f1', 'f2', 'f3'],
            toScreen: flat,
            routeChanges: [],
            ...over,
        });
    it('MAP-314: leaves out a way to a floor the level does not list', () => {
        expect(ask({ drawn: ['f1', 'f2'] }).map(e => e.to)).toEqual(['f1', 'f1']);
    });
    it('MAP-313: keeps ways to different floors or directions apart', () => {
        expect(ask().map(e => `${e.direction}>${e.to}`)).toEqual(['down>f1', 'drop>f1', 'up>f3']);
    });
    it('MAP-312: no walk data, no tags', () => {
        expect(ask({ nav: null })).toEqual([]);
    });
});

describe('floorExitLabel', () => {
    it.each([
        ['up', null, { arrow: '↑', text: 'To 1F', spoken: 'Up to 1F', needs: null }],
        ['down', null, { arrow: '↓', text: 'To 1F', spoken: 'Down to 1F', needs: null }],
        ['drop', null, { arrow: '⤓', text: 'To 1F', spoken: 'Drop to 1F', needs: null }],
        ['level', null, { arrow: '', text: 'To 1F', spoken: 'To 1F', needs: null }],
        [
            'up',
            'a small key',
            {
                arrow: '↑',
                text: 'To 1F',
                spoken: 'Up to 1F · needs a small key',
                needs: 'a small key',
            },
        ],
    ] as const)('MAP-312: %s needing %s', (direction, needs, words) => {
        expect(floorExitLabel(exit(0, { direction, needs }), '1F')).toEqual(words);
    });
});

describe('directionByButtons', () => {
    const order = ['f1', 'f2', 'f3'];
    it.each([
        ['f1', 'f3', 'up'],
        ['f3', 'f2', 'down'],
        ['f2', 'f3', 'up'],
    ] as const)('MAP-345: %s to %s is %s by the order of the buttons', (from, to, direction) => {
        const heights = direction === 'up' ? 'down' : 'up';
        expect(directionByButtons({ from, to, direction: heights }, order).direction).toBe(
            direction,
        );
    });
    it('MAP-345: a drop stays a drop, a level way stays without an arrow', () => {
        expect(
            directionByButtons({ from: 'f2', to: 'f1', direction: 'drop' }, order).direction,
        ).toBe('drop');
        expect(
            directionByButtons({ from: 'f1', to: 'f2', direction: 'level' }, order).direction,
        ).toBe('level');
    });
    it('MAP-345: a floor the buttons do not list keeps what the heights said', () => {
        expect(directionByButtons({ from: 'f1', to: 'x', direction: 'up' }, order).direction).toBe(
            'up',
        );
    });
});
