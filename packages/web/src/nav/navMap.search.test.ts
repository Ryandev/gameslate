import { describe, expect, it } from 'vitest';
import type { NavGraph, NavLink } from '@gameslate/sdk';
import { NavMap, type Spot } from './navMap.js';

const square = ([x0, z0, x1, z1]: [number, number, number, number]) => ({
    floor: 0,
    loops: [[x0, z0, x1, z0, x1, z1, x0, z1]],
});
const link = (
    [from, to]: [number, number],
    a: [number, number],
    b: [number, number],
    extra: Partial<NavLink> = {},
): NavLink => ({ from, to, a, b, kind: 'walk', ...extra });
const both = ([x, y]: [number, number], a: [number, number], b: [number, number]) => [
    link([x, y], a, b),
    link([y, x], a, b),
];
const at = ([x, z]: [number, number]): Spot => ({ layer: 'f1', world: [x, 0, z] });
const always = () => true;

/* Two areas that only a teleporter between two other areas joins to nothing: its presence makes
 * the search take no straight-line guess, so every link cheaper than the goal is expanded. */
const teleportPair = (first: number): { areas: NavGraph['areas']; links: NavLink[] } => ({
    areas: [square([1000, 0, 1100, 100]), square([2000, 0, 2100, 100])],
    links: [
        link([first, first + 1], [1100, 0], [1100, 100], { kind: 'teleport', dest: [2050, 50] }),
    ],
});

describe('NavMap search cost', () => {
    /* MAP-155 */
    it('does not enter a dead-end room that does not hold the goal (MAP-155)', () => {
        const rooms = [square([0, 0, 100, 100]), square([100, 0, 200, 100])];
        const closets = [0, 1, 2, 3].map(k => square([k * 20, 100, k * 20 + 20, 120]));
        const closetLinks = closets.flatMap((_, k) =>
            both([0, 2 + k], [k * 20, 100], [k * 20 + 20, 100]),
        );
        const tele = teleportPair(2 + closets.length);
        const make = (withClosets: boolean) =>
            new NavMap({
                f1: {
                    schemaVersion: 1,
                    areas: [...rooms, ...(withClosets ? closets : []), ...tele.areas],
                    links: [
                        ...both([0, 1], [100, 0], [100, 100]),
                        ...(withClosets ? closetLinks : []),
                        ...(withClosets
                            ? tele.links
                            : [
                                  link([2, 3], [1100, 0], [1100, 100], {
                                      kind: 'teleport',
                                      dest: [2050, 50],
                                  }),
                              ]),
                    ],
                },
            });
        const [bare, full] = [make(false), make(true)];
        const [a, b] = [
            bare.plan(at([10, 50]), at([190, 50]), always),
            full.plan(at([10, 50]), at([190, 50]), always),
        ];
        expect(b?.length).toBe(a?.length);
        /* the way in, the way back into the room the closets open off (it still has the closets
         * and the way on, so it isn't a dead end), and the goal; unpruned, four closet links
         * join them */
        expect(bare.lastSearchSteps).toBe(2);
        expect(full.lastSearchSteps).toBe(3);
    });

    it('still enters a dead-end room that holds the goal (MAP-155)', () => {
        const nav = new NavMap({
            f1: {
                schemaVersion: 1,
                areas: [square([0, 0, 100, 100]), square([100, 0, 200, 100])],
                links: both([0, 1], [100, 0], [100, 100]),
            },
        });
        expect(nav.plan(at([10, 50]), at([190, 50]), always)).not.toBeNull();
    });

    /* MAP-156: link e is queued dear from c, then cheaper from d. */
    it('expands each link once even when it was queued dearer first (MAP-156)', () => {
        const tele = teleportPair(5);
        const nav = new NavMap({
            f1: {
                schemaVersion: 1,
                areas: [
                    square([-100, 0, 0, 100]),
                    square([0, 0, 100, 100]),
                    square([100, 0, 300, 100]),
                    square([0, 100, 100, 101]),
                    square([100, 100, 300, 101]),
                    ...tele.areas,
                ],
                links: [
                    link([0, 1], [0, 0], [0, 10]),
                    link([0, 1], [0, 90], [0, 100]),
                    link([1, 2], [100, 90], [100, 94]),
                    ...tele.links,
                ],
            },
        });
        const route = nav.plan(at([-10, 50]), at([290, 50]), always);
        expect(route).not.toBeNull();
        /* links c, d and e once each, then the goal; a stale second e would make five */
        expect(nav.lastSearchSteps).toBe(4);
    });
});

describe('NavMap ways that need things', () => {
    /* A key door straight through the wall, or a longer way round through a switch door. */
    const graph: NavGraph = {
        schemaVersion: 1,
        areas: [square([0, 0, 100, 100]), square([100, 0, 200, 100]), square([0, 100, 200, 200])],
        links: [
            ...both([0, 1], [100, 0], [100, 100]).map(l => ({
                ...l,
                kind: 'door' as const,
                requires: { has: 'blue_keycard' },
                requiresLabel: 'the blue key',
            })),
            ...both([0, 2], [0, 100], [100, 100]).map(l => ({
                ...l,
                kind: 'door' as const,
                requires: { flag: 'switch_pulled' },
                requiresLabel: 'the switch',
            })),
            ...both([2, 1], [100, 100], [200, 100]),
        ],
    };
    const nothing = (l: NavLink) => !l.requires;

    it('goes round through a switch before it goes through a key door (MAP-157)', () => {
        const route = new NavMap({ f1: graph }).plan(at([90, 20]), at([110, 20]), nothing);
        expect(route?.needs).toEqual(['the switch']);
        expect(route?.legs.flatMap(l => l.points).some(p => p[2] >= 100)).toBe(true);
    });

    it('asks for the key when only a key door leads there (MAP-157)', () => {
        const keyOnly: NavGraph = { ...graph, links: graph.links.slice(0, 2) };
        const route = new NavMap({ f1: keyOnly }).plan(at([90, 20]), at([110, 20]), nothing);
        expect(route?.needs).toEqual(['the blue key']);
    });
});
