import { cellWithheld, type CellView, type NavLink } from '@mabelguide/sdk';
import type { FloorChange, NavMap, RoutePoint } from './navMap.js';

/*
 * The ways off a floor to another, marked on the Map without a route (MAP-312 to MAP-314): read
 * from the walk data's links, several close together made one, and none that the route's own tag
 * already marks.
 */

/** A tag's box on the screen, in pixels: ways whose tags would overlap there are one tag. */
export const TAG_BOX = { width: 64, height: 26 } as const;

/** Where a world point is on the screen now, in pixels: it moves with the zoom (MAP-313). */
export type ToScreen = (at: RoutePoint) => readonly [number, number];

/** Whether tags drawn at these two ways would overlap on the screen (touching edges don't). */
const overlap = (toScreen: ToScreen, a: RoutePoint, b: RoutePoint): boolean => {
    const [pa, pb] = [toScreen(a), toScreen(b)];
    return Math.abs(pa[0] - pb[0]) < TAG_BOX.width && Math.abs(pa[1] - pb[1]) < TAG_BOX.height;
};

/** A floor change as the Map marks it: a drop is its own kind of way down. */
export interface FloorExit extends Omit<FloorChange, 'direction'> {
    direction: FloorChange['direction'] | 'drop';
    /** where each way merged into this tag is (absent: the tag's own place) */
    members?: readonly RoutePoint[];
    /** the map cell its link names (MAP-340); absent: it names none */
    cell?: string;
}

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

/** Ways whose tags would overlap on the screen, one chaining to the next, become one at their
 * middle: the same floor, kind and need only. */
export function mergeExits(exits: readonly FloorExit[], toScreen: ToScreen): FloorExit[] {
    const joins = (g: Group, e: FloorExit) =>
        kindOf(g.first) === kindOf(e) && g.members.some(m => overlap(toScreen, m.at, e.at));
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
 * chain's end hole, not only its middle) is to the same floor under its tag. */
export function unmarkedByRoute(
    exits: readonly FloorExit[],
    routeChanges: readonly FloorChange[],
    toScreen: ToScreen,
): FloorExit[] {
    return exits.filter(
        e =>
            !routeChanges.some(
                c =>
                    c.from === e.from &&
                    c.to === e.to &&
                    (e.members ?? [e.at]).some(at => overlap(toScreen, c.at, at)),
            ),
    );
}

/** Two areas' floor heights this close are one (MAP-383), in the Zelda games' world units: measured
 * on all 192 ways between floors in both games' built maps, doors with a sill of 10 to 20 units are
 * level to a player, and the smallest real stair is 29 (Gerudo Training Ground), so 25 separates
 * them. Another game whose floors stand closer than that needs the number from its pack, not this
 * one (a metre-scale game would lose a real step's arrow). */
export const DOOR_LEVEL_TOLERANCE = 25;

/** A floor's height range, as the map's layers give it (`yRange`). */
type Floor = { id: string; yRange?: readonly [number, number] | undefined };

const contains = (a: readonly [number, number], b: readonly [number, number]) =>
    a[0] <= b[0] && a[1] >= b[1];

/**
 * Which way a way goes (MAP-351), read from the floors' own heights and never from the order the
 * pack lists them in: a pack may list a dungeon highest floor first or lowest first. A floor whose
 * range lies wholly above the other's (both ends higher) is up; where one range lies inside the
 * other (or they are equal, or one is not given) the stair's own direction, from the heights at it,
 * stands, and a level one has no arrow. A drop stays a drop.
 */
export function directionByHeights<
    T extends {
        from: string;
        to: string;
        direction: string;
        at?: RoutePoint;
        arrive?: RoutePoint;
    },
>(way: T, floors: readonly Floor[]): T {
    if (way.direction === 'drop') return way;
    /* MAP-383: the two areas' floor heights (what the nav data gives for each side, not a height at
     * the door) beat the floors' ranges; MAP-384: none given, none made up */
    if (way.at && way.arrive && Math.abs(way.arrive[1] - way.at[1]) <= DOOR_LEVEL_TOLERANCE) {
        return { ...way, direction: 'level' };
    }
    const [from, to] = [floors.find(f => f.id === way.from), floors.find(f => f.id === way.to)];
    const [a, b] = [from?.yRange, to?.yRange];
    if (!a || !b || contains(a, b) || contains(b, a)) return way;
    return { ...way, direction: b[0] > a[0] ? 'up' : 'down' };
}

/** A way to a floor that a pin drawn on the shown floor already marks: the floor it leads to and the
 * map cell it stands in. */
export interface PinnedWay {
    floor: string;
    cell?: string | undefined;
}

/** The ways that no drawn pin marks (MAP-643): a link and a pin are the same way when they name the
 * same floor and the same cell; where either names no cell both stay (no guess by distance). */
export const unpinned = (exits: readonly FloorExit[], pinned: readonly PinnedWay[]): FloorExit[] =>
    exits.filter(
        e => e.cell === undefined || !pinned.some(pin => pin.floor === e.to && pin.cell === e.cell),
    );

/** What the tags on the shown floor are: the ways the level lets the player see, merged. */
export function floorExitsToMark(p: {
    nav: NavMap | null;
    layerId: string;
    canPass: (l: NavLink) => boolean;
    /** the floors the level lists (SPOILERS-36): a way to another is not marked */
    drawn: readonly string[];
    /** the map's floors, for their height ranges (MAP-351) */
    layers: readonly Floor[];
    /** where a point is on the screen at this zoom (MAP-313) */
    toScreen: ToScreen;
    routeChanges: readonly FloorChange[];
    /** what the level draws of the shown floor's cells (MAP-99); none: every cell */
    cellView?: CellView;
    /** the shown floor holds rooms back, for a link that names no cell (MAP-350) */
    cellsHeld?: boolean;
    /** the ways a pin drawn on this floor marks already (MAP-643) */
    pinned?: readonly PinnedWay[];
}): FloorExit[] {
    if (!p.nav) return [];
    /* MAP-370: a link's own cell is the rule; the floor as a whole only where it names none */
    const held = (e: FloorExit) =>
        e.cell === undefined ? p.cellsHeld === true : cellWithheld(p.cellView, e.cell);
    const listed = p.nav
        .exits(p.layerId, p.canPass)
        .filter(e => p.drawn.includes(e.to) && !held(e))
        .map(e => directionByHeights(e, p.layers));
    /* before the merge: after it one tag may stand for a portal and a plain door to the same floor */
    const unmarked = unpinned(listed, p.pinned ?? []);
    return unmarkedByRoute(mergeExits(unmarked, p.toScreen), p.routeChanges, p.toScreen);
}

const ARROW = { up: '↑', down: '↓', drop: '⤓', level: '' } as const;

/** The arrow a way's direction gives (MAP-351), or none for a level way. */
export const arrowOf = (direction: keyof typeof ARROW): string => ARROW[direction];
const SPOKEN = { up: 'Up to', down: 'Down to', drop: 'Drop to', level: 'To' } as const;

/** A tag's words (MAP-352): its arrow and "To 1F", and the same read out ("Up to 1F"; `way`: of a floor named by the way it lies), and whether
 * the way is locked, which is drawn as a lock and never said: no reason is in a tag's words. */
export function floorExitLabel(e: FloorExit, toName: string, way = false) {
    return {
        arrow: ARROW[e.direction],
        text: `To ${toName}`,
        locked: e.needs !== null,
        /* a way's own words ("the upper floor") say the direction once: "Up to the upper floor" */
        spoken: `${SPOKEN[e.direction]} ${way ? `the ${toName.toLowerCase()}` : toName}`,
    };
}
