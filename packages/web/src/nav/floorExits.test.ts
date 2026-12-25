import { describe, expect, it } from 'vitest';
import type { CellView, NavGraph, NavLink } from '@gameslate/sdk';
import {
    EXIT_MERGE_METRES,
    floorExitLabel,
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

describe('mergeExits', () => {
    it('MAP-313: holes within the distance, one chaining to the next, are one tag at their middle', () => {
        const d = EXIT_MERGE_METRES;
        const merged = mergeExits([exit(0), exit(d), exit(2 * d)], 1);
        expect(merged).toHaveLength(1);
        expect(merged[0]?.at).toEqual([d, 10, 50]);
        expect(merged[0]?.arrive).toEqual([d, 0, 50]);
    });

    it('MAP-313: exactly the distance merges, a hair more does not', () => {
        const d = EXIT_MERGE_METRES;
        expect(mergeExits([exit(0), exit(d)], 1)).toHaveLength(1);
        expect(mergeExits([exit(0), exit(d + 0.001)], 1)).toHaveLength(2);
    });

    it("MAP-313: the distance is in the game's units per metre", () => {
        const d = EXIT_MERGE_METRES * 100;
        expect(mergeExits([exit(0), exit(d)], 100)).toHaveLength(1);
        expect(mergeExits([exit(0), exit(d + 1)], 100)).toHaveLength(2);
    });

    it('MAP-313: with no units per metre known, only ways at one spot join', () => {
        expect(mergeExits([exit(0), exit(0.001)], undefined)).toHaveLength(2);
        expect(mergeExits([exit(5), exit(5)], undefined)).toHaveLength(1);
    });

    it.each([
        ['another floor', { to: 'f0' }],
        ['another direction', { direction: 'down' as const }],
        ['another need', { needs: 'a small key' }],
    ])('MAP-313: ways to %s stay apart', (_, over) => {
        expect(mergeExits([exit(0), exit(1, over)], 1)).toHaveLength(2);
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
    it('MAP-313: leaves out a way the route tag already marks, within the distance', () => {
        const d = EXIT_MERGE_METRES;
        expect(unmarkedByRoute([exit(0)], [change(d)], 1)).toEqual([]);
        expect(unmarkedByRoute([exit(0)], [change(d + 0.001)], 1)).toHaveLength(1);
        expect(unmarkedByRoute([exit(0)], [change(0, 'f3')], 1)).toHaveLength(1);
    });

    it("MAP-313: a route using a long chain's end hole leaves the merged tag out, not only one near the middle", () => {
        const d = EXIT_MERGE_METRES;
        const chain = mergeExits(
            [0, 1, 2, 3, 4].map(k => exit(k * d * 0.9)),
            1,
        );
        expect(chain).toHaveLength(1);
        /* the middle is 7 m from either end: past the reach of the merged position alone */
        expect(unmarkedByRoute(chain, [change(0)], 1)).toEqual([]);
        expect(unmarkedByRoute(chain, [change(4 * d * 0.9)], 1)).toEqual([]);
        expect(unmarkedByRoute(chain, [change(30)], 1)).toHaveLength(1);
    });
});

describe('floorExitsToMark', () => {
    const ask = (over: Partial<Parameters<typeof floorExitsToMark>[0]> = {}) =>
        floorExitsToMark({
            nav,
            layerId: 'f2',
            canPass: open,
            drawn: ['f1', 'f2', 'f3'],
            unitsPerMeter: 1,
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

    describe('a link naming a cell (MAP-342)', () => {
        /* f2's door to f1 is in the tower, its two holes in the hall and the cellar's is in none */
        const cells = new NavMap({
            f1: graph(0, []),
            f2: graph(10, [
                via(10, { toLayer: 'f1', cell: 'tower' }),
                via(60, { toLayer: 'f1', kind: 'drop', cell: 'hall' }),
                via(80, { toLayer: 'f1', kind: 'drop' }),
            ]),
        });
        const held =
            (...cells: string[]): CellView =>
            cell =>
                cell !== undefined && cells.includes(cell) ? 'withheld' : 'shown';
        const marked = (cellView?: CellView) =>
            floorExitsToMark({
                nav: cells,
                layerId: 'f2',
                canPass: open,
                drawn: ['f1', 'f2'],
                unitsPerMeter: 1,
                routeChanges: [],
                ...(cellView ? { cellView } : {}),
            }).map(e => `${e.direction}@${e.at[0]}`);

        it('MAP-342: leaves out the way in a cell the level holds back, and draws it once explored', () => {
            expect(marked(held('tower'))).toEqual(['drop@60', 'drop@80']);
            expect(marked(held())).toEqual(['down@10', 'drop@60', 'drop@80']);
        });

        it('MAP-342: draws a link that names no cell, whatever is held back', () => {
            expect(marked(held('tower', 'hall'))).toEqual(['drop@80']);
        });

        it('MAP-342: with no view of the cells, every way is drawn', () => {
            expect(marked()).toEqual(['down@10', 'drop@60', 'drop@80']);
        });

        it('MAP-342: merges only the ways that are drawn', () => {
            const near = new NavMap({
                f1: graph(0, []),
                f2: graph(10, [
                    via(60, { toLayer: 'f1', kind: 'drop', cell: 'hall' }),
                    via(62, { toLayer: 'f1', kind: 'drop' }),
                ]),
            });
            const got = floorExitsToMark({
                nav: near,
                layerId: 'f2',
                canPass: open,
                drawn: ['f1', 'f2'],
                unitsPerMeter: 1,
                routeChanges: [],
                cellView: held('hall'),
            });
            expect(got.map(e => e.at[0])).toEqual([62]);
        });
    });
});

describe('floorExitLabel', () => {
    it.each([
        ['up', null, { arrow: '↑', text: 'To 1F', spoken: 'Up to 1F' }],
        ['down', null, { arrow: '↓', text: 'To 1F', spoken: 'Down to 1F' }],
        ['drop', null, { arrow: '⤓', text: 'To 1F', spoken: 'Drop to 1F' }],
        ['level', null, { arrow: '', text: 'To 1F', spoken: 'To 1F' }],
        [
            'up',
            'a small key',
            {
                arrow: '↑',
                text: 'To 1F · needs a small key',
                spoken: 'Up to 1F · needs a small key',
            },
        ],
    ] as const)('MAP-312: %s needing %s', (direction, needs, words) => {
        expect(floorExitLabel(exit(0, { direction, needs }), '1F')).toEqual(words);
    });
});
