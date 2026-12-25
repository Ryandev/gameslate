import type { NavLink } from '@gameslate/sdk';
import type { FloorChange, NavMap, RoutePoint } from './navMap.js';

/*
 * The ways off a floor to another, marked on the Map without a route (MAP-312 to MAP-314): read
 * from the walk data's links, several close together made one, and none that the route's own tag
 * already marks.
 */

/** Ways to one floor this close (in metres, times the game's units per metre) are one tag. */
export const EXIT_MERGE_METRES = 4;

/** A floor change as the Map marks it: a drop is its own kind of way down. */
export interface FloorExit extends Omit<FloorChange, 'direction'> {
    direction: FloorChange['direction'] | 'drop';
    /** where each way merged into this tag is (absent: the tag's own place) */
    members?: readonly RoutePoint[];
}

/* A game that gives no units per metre has no distance to merge by: only ways at one spot join. */
const reachOf = (unitsPerMeter: number | undefined) => EXIT_MERGE_METRES * (unitsPerMeter ?? 0);

const distance = (a: RoutePoint, b: RoutePoint) => Math.hypot(a[0] - b[0], a[2] - b[2]);

const mean = (points: readonly RoutePoint[]): RoutePoint => {
    const average = (k: 0 | 1 | 2) => points.reduce((s, p) => s + p[k], 0) / points.length;
    return [average(0), average(1), average(2)];
};

/* Ways to the same floor, in the same direction, needing the same thing, may join. */
const kindOf = (e: FloorExit) => `${e.from}|${e.to}|${e.direction}|${e.needs ?? ''}`;

interface Group {
    /** the earliest member: the group keeps its place in the list */
    first: FloorExit;
    members: FloorExit[];
}

/** Ways within `EXIT_MERGE_METRES` of one another, one chaining to the next, become one at their middle. */
export function mergeExits(
    exits: readonly FloorExit[],
    unitsPerMeter: number | undefined,
): FloorExit[] {
    const reach = reachOf(unitsPerMeter);
    const joins = (g: Group, e: FloorExit) =>
        kindOf(g.first) === kindOf(e) && g.members.some(m => distance(m.at, e.at) <= reach);
    const earlier = (a: FloorExit, b: FloorExit) => (exits.indexOf(a) <= exits.indexOf(b) ? a : b);
    let groups: Group[] = [];
    for (const e of exits) {
        const near = groups.filter(g => joins(g, e));
        const members = [...near.flatMap(g => g.members), e];
        const first = members.reduce(earlier);
        groups = [...groups.filter(g => !near.includes(g)), { first, members }];
    }
    return groups
        .sort((a, b) => exits.indexOf(a.first) - exits.indexOf(b.first))
        .map(g => ({
            ...g.first,
            at: mean(g.members.map(m => m.at)),
            arrive: mean(g.members.map(m => m.arrive)),
            members: g.members.map(m => m.at),
        }));
}

/** Those the route's own tag (MAP-13) doesn't already mark: none of the ways it stands for (a
 * chain's end hole, not only its middle) is to the same floor within reach. */
export function unmarkedByRoute(
    exits: readonly FloorExit[],
    routeChanges: readonly FloorChange[],
    unitsPerMeter: number | undefined,
): FloorExit[] {
    const reach = reachOf(unitsPerMeter);
    return exits.filter(
        e =>
            !routeChanges.some(
                c =>
                    c.from === e.from &&
                    c.to === e.to &&
                    (e.members ?? [e.at]).some(at => distance(c.at, at) <= reach),
            ),
    );
}

/**
 * Which way a way goes by the order of the floor buttons (MAP-345), the same order the names are
 * read in, so an arrow can't contradict them. A drop, a way between floors the buttons don't
 * list and one the walk data calls level keep what they were.
 */
export function directionByButtons<T extends { from: string; to: string; direction: string }>(
    way: T,
    order: readonly string[],
): T {
    const [from, to] = [order.indexOf(way.from), order.indexOf(way.to)];
    if (way.direction === 'drop' || way.direction === 'level' || from < 0 || to < 0) return way;
    return { ...way, direction: to > from ? 'up' : 'down' };
}

/** What the tags on the shown floor are: the ways the level lets the player see, merged. */
export function floorExitsToMark(p: {
    nav: NavMap | null;
    layerId: string;
    canPass: (l: NavLink) => boolean;
    /** the floors the level lists (SPOILERS-36): a way to another is not marked */
    drawn: readonly string[];
    /** every floor's id in the order of the floor buttons, lowest first (MAP-345) */
    order: readonly string[];
    unitsPerMeter: number | undefined;
    routeChanges: readonly FloorChange[];
}): FloorExit[] {
    if (!p.nav) return [];
    const listed = p.nav
        .exits(p.layerId, p.canPass)
        .filter(e => p.drawn.includes(e.to))
        .map(e => directionByButtons(e, p.order));
    return unmarkedByRoute(mergeExits(listed, p.unitsPerMeter), p.routeChanges, p.unitsPerMeter);
}

const ARROW = { up: '↑', down: '↓', drop: '⤓', level: '' } as const;
const SPOKEN = { up: 'Up to', down: 'Down to', drop: 'Drop to', level: 'To' } as const;

/** A tag's words: its arrow, its text ("To 1F · needs a small key") and the same read out in full. */
export function floorExitLabel(e: FloorExit, toName: string) {
    const needs = e.needs ? ` · needs ${e.needs}` : '';
    return {
        arrow: ARROW[e.direction],
        text: `To ${toName}${needs}`,
        spoken: `${SPOKEN[e.direction]} ${toName}${needs}`,
    };
}
