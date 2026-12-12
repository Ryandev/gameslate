import { describe, expect, it } from 'vitest';
import { NavGraphSchema, navGraphProblems, type NavGraph, type NavLink } from './navigation.js';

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

    it('keeps a graph without floor links valid, and refuses an empty floor name', () => {
        expect(NavGraphSchema.safeParse(graph(1, [link({})])).success).toBe(true);
        expect(NavGraphSchema.safeParse(graph(1, [link({ toLayer: '' })])).success).toBe(false);
    });
});
