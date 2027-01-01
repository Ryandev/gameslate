import { describe, expect, it } from 'vitest';
import { navGraphFaults, navGraphProblems, navReturnProblems } from './navigation.js';
import { NavGraphSchema, type NavGraph, type NavLink } from './navigation-schema.js';

const area = { floor: 0, loops: [[0, 0, 10, 0, 10, 10, 0, 10]] };
const link = (extra: Partial<NavLink>): NavLink => ({
    from: 0,
    to: 0,
    a: [0, 0],
    b: [0, 10],
    kind: 'door',
    ...extra,
});
const graph = (areas: number, links: NavLink[]): NavGraph => ({
    schemaVersion: 1,
    areas: Array.from({ length: areas }, () => area),
    links,
});

describe('navGraphProblems', () => {
    it('MAP-14: finds nothing wrong when every link, across floors too, leads somewhere', () => {
        expect(
            navGraphProblems({
                f1: graph(2, [link({ to: 1 }), link({ from: 1, to: 0, toLayer: 'f2' })]),
                f2: graph(1, [link({ to: 1, toLayer: 'f1', dest: [5, 5] })]),
            }),
        ).toEqual([]);
    });

    it('MAP-14: names the floor of a link to a floor with no graph, or to an area not there', () => {
        expect(
            navGraphProblems({
                f1: graph(1, [link({ toLayer: 'basement' }), link({ to: 3, toLayer: 'f2' })]),
                f2: graph(1, [link({ from: 2 }), link({ to: 1 })]),
            }),
        ).toEqual([
            'floor "f1" link 0 leads to floor "basement", which has no walk graph',
            'floor "f1" link 1 leads to area 3 of floor "f2", which isn\'t there',
            'floor "f2" link 0 leaves from area 2, which isn\'t there',
            'floor "f2" link 1 leads to area 1 of floor "f2", which isn\'t there',
        ]);
    });

    it('MAP-14: gives each fault its floor and kind, for the UI to word', () => {
        expect(
            navGraphFaults({
                f1: graph(1, [link({ toLayer: 'basement' }), link({ to: 3, toLayer: 'f2' })]),
                f2: graph(1, [link({ from: 2 })]),
            }),
        ).toEqual([
            { kind: 'no-floor', layer: 'f1', link: 0, target: 'basement' },
            { kind: 'no-area', layer: 'f1', link: 1, target: 'f2', area: 3 },
            { kind: 'no-from', layer: 'f2', link: 0, area: 2 },
        ]);
    });

    it('keeps a graph without floor links valid, and refuses an empty floor name', () => {
        expect(NavGraphSchema.safeParse(graph(1, [link({})])).success).toBe(true);
        expect(NavGraphSchema.safeParse(graph(1, [link({ toLayer: '' })])).success).toBe(false);
    });

    it('MAP-340: reads a link that names a cell, and one that names none as before', () => {
        const named = NavGraphSchema.parse(graph(1, [link({ cell: 'hall' })]));
        expect(named.links[0]?.cell).toBe('hall');
        const plain = NavGraphSchema.parse(graph(1, [link({})]));
        expect(plain.links[0]).not.toHaveProperty('cell');
    });

    it('MAP-340: refuses a cell that is not a cell id', () => {
        expect(NavGraphSchema.safeParse(graph(1, [link({ cell: 'No Good!' })])).success).toBe(
            false,
        );
        expect(NavGraphSchema.safeParse(graph(1, [link({ cell: '' })])).success).toBe(false);
    });
});

describe('navReturnProblems (MAP-367)', () => {
    const there = (extra: Partial<NavLink> = {}) =>
        link({ to: 0, toLayer: 'f2', kind: 'walk', ...extra });
    const back = link({ to: 0, toLayer: 'f1', kind: 'walk' });

    it('finds nothing when every way to another floor has a way back, or is a drop', () => {
        expect(
            navReturnProblems({
                f1: graph(1, [there(), link({ toLayer: 'f3', kind: 'drop' })]),
                f2: graph(1, [back]),
                f3: graph(1, []),
            }),
        ).toEqual([]);
    });

    it('names a floor link with no way back, and ignores same-floor links', () => {
        expect(
            navReturnProblems({
                f1: graph(1, [link({ kind: 'walk' }), there()]),
                f2: graph(1, [link({ kind: 'walk' })]),
            }),
        ).toEqual(['floor "f1" link 1 leads to floor "f2", which has no link back']);
    });

    it('lets the plugin name a one-way door with why, and refuses a stale or unexplained entry', () => {
        const both = { f1: graph(1, [there()]), f2: graph(1, [back]) };
        const lone = { f1: graph(1, [there()]), f2: graph(1, []) };
        expect(navReturnProblems(lone, [{ layer: 'f1', link: 0, why: 'a one-way chute' }])).toEqual(
            [],
        );
        expect(navReturnProblems(lone, [{ layer: 'f1', link: 0, why: ' ' }])).toEqual([
            'floor "f1" link 0 is named one-way with no reason',
            'floor "f1" link 0 leads to floor "f2", which has no link back',
        ]);
        expect(navReturnProblems(both, [{ layer: 'f1', link: 0, why: 'x' }])).toEqual([
            'floor "f1" link 0 is named one-way but has a way back, so drop it from the list',
        ]);
    });
});
