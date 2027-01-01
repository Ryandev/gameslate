import { describe, expect, it } from 'vitest';
import type { CellView, NavGraph, NavLink } from '@mabelguide/sdk';
import {
    TAG_BOX,
    type ToScreen,
    floorExitLabel,
    directionByHeights,
    floorExitsToMark,
    unpinned,
    mergeExits,
    unmarkedByRoute,
    type FloorExit,
} from './floorExits.js';
import type { FloorChange } from './navMap.js';
import { NavMap } from './navMap.js';

/* a storey is 100 units: a step under 25 is a door sill (MAP-383) */
const square = (floor: number) => ({
    floor: floor * 10,
    loops: [[0, 0, 100, 0, 100, 100, 0, 100]],
});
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
            layers: [
                { id: 'f1', yRange: [0, 5] as [number, number] },
                { id: 'f2', yRange: [5, 15] as [number, number] },
                { id: 'f3', yRange: [15, 25] as [number, number] },
            ],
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

describe('a link naming a cell (MAP-370)', () => {
    /* f2's door to f1 is in the tower, its hole in the hall, and one hole names no cell */
    const cells = new NavMap({
        f1: graph(0, []),
        f2: graph(10, [
            via(10, { toLayer: 'f1', cell: 'tower' }),
            via(60, { toLayer: 'f1', kind: 'drop', cell: 'hall' }),
            via(80, { toLayer: 'f1', kind: 'drop' }),
        ]),
    });
    const held =
        (...held: string[]): CellView =>
        cell =>
            cell !== undefined && held.includes(cell) ? 'withheld' : 'shown';
    const marked = (over: Partial<Parameters<typeof floorExitsToMark>[0]> = {}) =>
        floorExitsToMark({
            nav: cells,
            layerId: 'f2',
            canPass: open,
            drawn: ['f1', 'f2'],
            layers: [
                { id: 'f1', yRange: [0, 5] as [number, number] },
                { id: 'f2', yRange: [5, 15] as [number, number] },
            ],
            toScreen: ([x, , z]) => [x * 10, z * 10],
            routeChanges: [],
            ...over,
        }).map(e => `${e.direction}@${e.at[0]}`);

    it('MAP-370: leaves out the way in a cell the level holds back, and draws it once explored', () => {
        expect(marked({ cellView: held('tower') })).toEqual(['drop@60', 'drop@80']);
        expect(marked({ cellView: held() })).toEqual(['down@10', 'drop@60', 'drop@80']);
    });

    it("MAP-370: the link's own cell is the rule, whatever the layer holds back", () => {
        expect(marked({ cellView: held(), cellsHeld: true })).toEqual(['down@10', 'drop@60']);
    });

    it('MAP-370: a link that names no cell follows the floor as a whole (MAP-350)', () => {
        expect(marked({ cellView: held('tower'), cellsHeld: true })).toEqual(['drop@60']);
        expect(marked({ cellView: held('tower'), cellsHeld: false })).toEqual([
            'drop@60',
            'drop@80',
        ]);
    });

    it('MAP-370: with no view of the cells, every way is drawn', () => {
        expect(marked()).toEqual(['down@10', 'drop@60', 'drop@80']);
    });

    it('MAP-370: merges only the ways that are drawn', () => {
        const near = new NavMap({
            f1: graph(0, []),
            f2: graph(10, [
                via(60, { toLayer: 'f1', kind: 'drop', cell: 'hall' }),
                via(62, { toLayer: 'f1', kind: 'drop', cell: 'yard' }),
            ]),
        });
        expect(marked({ nav: near, cellView: held('hall') })).toEqual(['drop@62']);
    });
});

describe('floorExitLabel', () => {
    it.each([
        ['up', null, { arrow: '↑', text: 'To 1F', spoken: 'Up to 1F', locked: false }],
        ['down', null, { arrow: '↓', text: 'To 1F', spoken: 'Down to 1F', locked: false }],
        ['drop', null, { arrow: '⤓', text: 'To 1F', spoken: 'Drop to 1F', locked: false }],
        ['level', null, { arrow: '', text: 'To 1F', spoken: 'To 1F', locked: false }],
        [
            'up',
            'a small key',
            {
                arrow: '↑',
                text: 'To 1F',
                spoken: 'Up to 1F',
                locked: true,
            },
        ],
    ] as const)('MAP-352: %s needing %s says only where it goes', (direction, needs, words) => {
        expect(floorExitLabel(exit(0, { direction, needs }), '1F')).toEqual(words);
    });
});

describe('directionByHeights', () => {
    /* what the real maps list: a dungeon highest floor first as often as lowest first, and Fire's
     * 4F lying inside the range of the floors beside it */
    const stacked = [
        { id: 'low', yRange: [-5, 5] as [number, number] },
        { id: 'high', yRange: [5, 15] as [number, number] },
    ];
    const nested = [
        { id: 'wide', yRange: [1960, 4960] as [number, number] },
        { id: 'inner', yRange: [3560, 4700] as [number, number] },
    ];
    const way = (from: string, to: string, direction: string) => ({ from, to, direction });
    const dir = (w: ReturnType<typeof way>, layers: typeof stacked) =>
        directionByHeights(w, layers).direction;

    it.each([
        ['listed lowest first', stacked],
        ['listed highest first', [...stacked].reverse()],
    ])(
        'MAP-351: a floor wholly above the other is up, %s, whatever the stair says',
        (_, layers) => {
            expect(dir(way('low', 'high', 'down'), layers)).toBe('up');
            expect(dir(way('high', 'low', 'up'), layers)).toBe('down');
        },
    );

    it.each([
        ['listed wide first', nested],
        ['listed inner first', [...nested].reverse()],
    ])("MAP-351: one range inside the other takes the stair's own direction, %s", (_, layers) => {
        expect(dir(way('wide', 'inner', 'up'), layers)).toBe('up');
        expect(dir(way('wide', 'inner', 'down'), layers)).toBe('down');
        expect(dir(way('inner', 'wide', 'down'), layers)).toBe('down');
    });

    it('MAP-351: a nested pair whose stair is level has no arrow', () => {
        expect(dir(way('wide', 'inner', 'level'), nested)).toBe('level');
    });

    it("MAP-351: equal ranges, or a floor with no range, take the stair's own direction", () => {
        const equal = [
            { id: 'a', yRange: [0, 10] as [number, number] },
            { id: 'b', yRange: [0, 10] as [number, number] },
        ];
        expect(dir(way('a', 'b', 'up'), equal)).toBe('up');
        expect(dir(way('a', 'x', 'down'), stacked)).toBe('down');
        expect(dir(way('a', 'b', 'up'), [{ id: 'a' }, { id: 'b' }] as typeof stacked)).toBe('up');
    });

    it('MAP-351: a drop stays a drop', () => {
        expect(dir(way('high', 'low', 'drop'), stacked)).toBe('drop');
    });
});

describe('a door level on both sides (MAP-383, MAP-384)', () => {
    /* ranges that are not nested and differ, so MAP-351 alone would say up */
    const floors = [
        { id: 'low', yRange: [-5, 5] as [number, number] },
        { id: 'high', yRange: [5, 15] as [number, number] },
    ];
    const door = (direction: string, heights?: [number, number]) => ({
        from: 'low',
        to: 'high',
        direction,
        ...(heights
            ? {
                  at: [0, heights[0], 0] as [number, number, number],
                  arrive: [0, heights[1], 0] as [number, number, number],
              }
            : {}),
    });
    const dir = (w: ReturnType<typeof door>) => directionByHeights(w, floors).direction;

    it('MAP-383: equal heights at the door are level, whatever the rooms average', () => {
        expect(dir(door('level', [100, 100]))).toBe('level');
    });

    it('MAP-383: heights within the tolerance are level, over a stair that reads up or down', () => {
        expect(dir(door('up', [100, 100.5]))).toBe('level');
        expect(dir(door('down', [100.5, 100]))).toBe('level');
    });

    it('MAP-383: heights that differ keep the arrow the floors give', () => {
        expect(dir(door('level', [100, 150]))).toBe('up');
        expect(dir(door('up', [150, 100]))).toBe('up');
    });

    it('MAP-383: a drop stays a drop at equal heights', () => {
        expect(dir(door('drop', [100, 100]))).toBe('drop');
    });

    it('MAP-384: no heights at the door falls back on the floors', () => {
        expect(dir(door('down'))).toBe('up');
    });
});

describe('a level way beside a stair, through the marks (MAP-383)', () => {
    /* f1 has a ground area (10) and a gallery (30); f2 is one area at 10: the door from the ground
     * to f2 is level, the stair from the gallery is not, and they stand a step apart on the screen */
    const both = new NavMap({
        f1: {
            schemaVersion: 1,
            areas: [square(10), square(30)],
            links: [
                via(10, { toLayer: 'f2', from: 0 }),
                via(12, { toLayer: 'f2', from: 1, kind: 'door' }),
            ],
        },
        f2: {
            schemaVersion: 1,
            areas: [square(10)],
            links: [
                via(10, { toLayer: 'f1', to: 0 }),
                via(12, { toLayer: 'f1', to: 1, kind: 'door' }),
            ],
        },
    });
    /* ranges that are not nested: MAP-351 alone would say every way is "up" or "down" */
    const layers = [
        { id: 'f1', yRange: [0, 50] as [number, number] },
        { id: 'f2', yRange: [60, 80] as [number, number] },
    ];
    const marks = (layerId: string) =>
        floorExitsToMark({
            nav: both,
            layerId,
            canPass: open,
            drawn: ['f1', 'f2'],
            layers,
            toScreen: ([x, , z]) => [x, z],
            routeChanges: [],
        }).map(e => `${e.direction}@${e.at[0]}`);

    it('MAP-383: a level way and a stair side by side stay two tags', () => {
        expect(marks('f1')).toEqual(['level@10', 'up@12']);
    });

    it('MAP-383: the same pair seen from the other floor: the level way is level, the stair down', () => {
        expect(marks('f2')).toEqual(['level@10', 'down@12']);
    });
});

describe("the tolerance is the Zelda games' own, 25 units (MAP-383)", () => {
    const floors = [
        { id: 'low', yRange: [-5, 5] as [number, number] },
        { id: 'high', yRange: [5, 15] as [number, number] },
    ];
    const via2 = (at: number, arrive: number) =>
        directionByHeights(
            {
                from: 'low',
                to: 'high',
                direction: 'down',
                at: [0, at, 0] as [number, number, number],
                arrive: [0, arrive, 0] as [number, number, number],
            },
            floors,
        ).direction;

    it.each<[string, number, number, string]>([
        ['a sill of 20 (Jabu-Jabu -320 -> -340) is level', -320, -340, 'level'],
        ['a sill of 10 is level', -300, -310, 'level'],
        ['exactly 25 is level', 0, 25, 'level'],
        ['25.01 keeps the arrow the floors give', 0, 25.01, 'up'],
        ['the smallest real stair, 29 (Gerudo Training Ground), keeps its arrow', 0, 29, 'up'],
        ['the same stair coming down keeps it too', 29, 0, 'up'],
    ])('%s', (_name, at, arrive, expected) => {
        expect(via2(at, arrive)).toBe(expected);
    });
});

describe('MAP-643: a way a drawn pin marks has no tag of its own', () => {
    const way = (to: string, cell?: string, x = 0): FloorExit =>
        exit(x, { to, ...(cell && { cell }) });
    it('leaves out a link naming the same floor and the same cell as the pin', () => {
        expect(unpinned([way('f1', 'a1')], [{ floor: 'f1', cell: 'a1' }])).toEqual([]);
    });
    it('keeps it where the floor, or the cell, differs', () => {
        expect(unpinned([way('f1', 'a1')], [{ floor: 'f3', cell: 'a1' }])).toHaveLength(1);
        expect(unpinned([way('f1', 'a1')], [{ floor: 'f1', cell: 'b2' }])).toHaveLength(1);
    });
    it('keeps both where either names no cell: no guess by distance', () => {
        expect(unpinned([way('f1')], [{ floor: 'f1', cell: 'a1' }])).toHaveLength(1);
        expect(unpinned([way('f1', 'a1')], [{ floor: 'f1' }])).toHaveLength(1);
        expect(unpinned([way('f1')], [{ floor: 'f1' }])).toHaveLength(1);
    });
    it('keeps the door beside a portal to the same floor: it leaves before the merge', () => {
        const [door, portal] = [way('f1', 'a1', 0), way('f1', 'b2', 1)];
        const left = unpinned([door, portal], [{ floor: 'f1', cell: 'b2' }]);
        expect(left).toEqual([door]);
        expect(mergeExits([door, portal], flat)).toHaveLength(1);
    });
});
