import {
    navGraphFaults,
    navGraphFaultText,
    type NavArea,
    type NavGraph,
    type NavGraphFault,
    type NavLink,
} from '@gameslate/sdk';
import { portal, pullTight, type XZ } from './funnel.js';
import { needsKey } from './needs.js';
import { linkOf, WaysTo, type Link, type Network } from './waysTo.js';

/*
 * Routing over a place's navigation graphs (sdk NavGraph, one per map floor), in the browser:
 * which area a point is in, the cheapest way between two points through the areas' openings and
 * up or down the links between floors, and a path pulled tight through those openings.
 * Points are world (x, z); heights come from the areas' floors.
 */

export type { XZ } from './funnel.js';
/** A route point in world space: x, height, z. */
export type RoutePoint = [number, number, number];

/** A point to route from or to: where it is in the world, and the map floor it's on. */
export interface Spot {
    layer: string;
    world: readonly [number, number, number];
}

/** A stretch of route on one floor, drawn only when that floor is shown. */
export interface RouteLeg {
    layer: string;
    points: RoutePoint[];
}

/** Where a route goes up or down to another floor (stairs, a door between floors). */
export interface FloorChange {
    /** the floor it leaves, and where (the stairs or door) */
    from: string;
    at: RoutePoint;
    /** the floor it arrives on, and where */
    to: string;
    arrive: RoutePoint;
    direction: 'up' | 'down' | 'level';
    /** what the way needs that the player doesn't have (the route is planned through it anyway) */
    needs: string | null;
}

export interface Route {
    legs: RouteLeg[];
    /** walking distance along the route, in world units */
    length: number;
    /** what the route needs that the player doesn't have (only when no route works without it) */
    needs: string[];
    floorChanges: FloorChange[];
}

interface Area {
    layer: string;
    area: NavArea;
    box: [number, number, number, number];
}

/** A route's two points and the areas they're in. */
interface Ends {
    from: XZ;
    start: number;
    to: XZ;
    goal: number;
}

/** A stretch of route between jumps: from a point on one floor, through openings, to a point. */
interface Pull {
    layer: string;
    /** the area it starts in */
    area: number;
    start: XZ;
    openings: Array<[XZ, XZ]>;
    end: XZ;
}

function insideLoop(loop: readonly number[], x: number, z: number): boolean {
    let inside = false;
    for (let i = 0, j = loop.length - 2; i < loop.length; j = i, i += 2) {
        const xi = loop[i] ?? 0;
        const zi = loop[i + 1] ?? 0;
        const xj = loop[j] ?? 0;
        const zj = loop[j + 1] ?? 0;
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
}

function boxOf(a: NavArea): [number, number, number, number] {
    const xs = a.loops.flatMap(l => l.filter((_, i) => i % 2 === 0));
    const zs = a.loops.flatMap(l => l.filter((_, i) => i % 2 === 1));
    return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

const contains = ({ area, box }: Area, x: number, z: number) =>
    x >= box[0] &&
    z >= box[1] &&
    x <= box[2] &&
    z <= box[3] &&
    area.loops.reduce((inside, loop) => (insideLoop(loop, x, z) ? !inside : inside), false);

const lengthOf = (points: readonly RoutePoint[]) =>
    points.reduce((sum, p, k) => {
        const q = points[k - 1];
        return q ? sum + Math.hypot(p[0] - q[0], p[2] - q[2]) : sum;
    }, 0);

/** A place's walk graphs with links that lead nowhere (MAP-14): routing can't use them. */
export class NavGraphsUnfit extends Error {
    constructor(readonly faults: readonly NavGraphFault[]) {
        super(`the walk graphs don't fit together (${faults.map(navGraphFaultText).join('; ')})`);
        this.name = 'NavGraphsUnfit';
    }
}

/* Keep the line off the walls by about a player's radius. */
const CLEARANCE_M = 0.5;

/* Goals whose ways are kept: "Route all" plans to 24 stops, and each may be looked for three times
 * (open, past switches, past keys). Each takes some 13 bytes a link, so a place of very many links
 * (the largest seen has 55,000) keeps fewer, still 24 and more. */
const KNOWN_MAX = 72;
const KNOWN_LINKS_MAX = 2_000_000;

export class NavMap {
    private readonly areas: Area[] = [];
    private readonly net: Network;
    /** the links that need something, as indexes into the network's */
    private readonly needing: readonly number[];
    private readonly known = new Map<string, WaysTo>();
    private readonly knownMax: number;
    private readonly clearance: number;
    /** links the searches have settled so far: what planning costs (MAP-80) */
    searchSteps = 0;

    /** Throws, naming the floor, when a link leads to an area or a floor that isn't there. */
    constructor(
        graphs: Readonly<Record<string, NavGraph>>,
        { unitsPerMeter }: { unitsPerMeter: number },
    ) {
        this.clearance = CLEARANCE_M * unitsPerMeter;
        const faults = navGraphFaults(graphs);
        if (faults.length > 0) throw new NavGraphsUnfit(faults);
        const offset = new Map<string, number>();
        for (const [layer, graph] of Object.entries(graphs)) {
            offset.set(layer, this.areas.length);
            for (const area of graph.areas) this.areas.push({ layer, area, box: boxOf(area) });
        }
        const links = Object.entries(graphs).flatMap(([layer, graph]) =>
            graph.links.map((link): Link => {
                const toLayer = link.toLayer ?? layer;
                const from = (offset.get(layer) ?? 0) + link.from;
                const to = (offset.get(toLayer) ?? 0) + link.to;
                return linkOf(link, from, to, [layer, toLayer]);
            }),
        );
        const outgoing: number[][] = this.areas.map(() => []);
        const incoming: number[][] = this.areas.map(() => []);
        links.forEach((l, i) => {
            outgoing[l.from]?.push(i);
            incoming[l.to]?.push(i);
        });
        const factor = (area: number) => this.areas[area]?.area.costFactor ?? 1;
        this.net = { links, outgoing, incoming, factor };
        this.knownMax = Math.min(KNOWN_MAX, Math.ceil(KNOWN_LINKS_MAX / (links.length + 1)));
        this.needing = links.flatMap((l, i) => (l.link.requires ? [i] : []));
    }

    /**
     * The area a point on a floor is in, or null (outside the walk graph, or inside a wall). Where
     * areas overlap on one floor (a ledge over a room), the one whose floor is nearest the height.
     */
    areaAt(layer: string, x: number, z: number, y?: number): number | null {
        let best: number | null = null;
        let bestGap = Infinity;
        this.areas.forEach((a, i) => {
            if (a.layer !== layer || !contains(a, x, z)) return;
            const gap = y === undefined ? 0 : Math.abs(a.area.floor - y);
            if (gap < bestGap) [best, bestGap] = [i, gap];
        });
        return best;
    }

    /** The floor whose walk graph holds a point (nearest in height), or null. */
    layerAt(world: readonly [number, number, number]): string | null {
        let best: string | null = null;
        let bestGap = Infinity;
        for (const a of this.areas) {
            const gap = Math.abs(a.area.floor - world[1]);
            if (gap < bestGap && contains(a, world[0], world[2])) [best, bestGap] = [a.layer, gap];
        }
        return best;
    }

    private floor(area: number): number {
        return this.areas[area]?.area.floor ?? 0;
    }

    /* The ways to a goal through the links that pass, kept from the last plans that led there. */
    private waysTo(goal: number, to: XZ, passes: readonly boolean[]): WaysTo {
        const key = `${goal}:${to.join()}:${passes.map(Number).join('')}`;
        const known = this.known.get(key);
        const ways = known ?? new WaysTo(this.net, { area: goal, at: to }, this.passing(passes));
        this.known.delete(key);
        this.known.set(key, ways);
        for (const oldest of this.known.keys()) {
            if (this.known.size <= this.knownMax) break;
            this.known.delete(oldest);
        }
        return ways;
    }

    /* Whether each link passes, from which of the links that need something do. */
    private passing(passes: readonly boolean[]): (link: number) => boolean {
        const shut = new Set(this.needing.filter((_, i) => !passes[i]));
        return link => !shut.has(link);
    }

    private search({ from, start, to, goal }: Ends, passes: readonly boolean[]): number[] | null {
        const ways = this.waysTo(goal, to, passes);
        const before = ways.steps;
        const seq = ways.from(start, from);
        this.searchSteps += ways.steps - before;
        return seq;
    }

    /*
     * The cheapest way open to the player; with none, one that waits only for something done (a
     * switch, a room cleared), and only then one that needs a key (MAP-81).
     */
    private wayThrough(ends: Ends, canPass: (l: NavLink) => boolean): number[] | null {
        const needing = this.needing.flatMap(i => this.net.links[i]?.link ?? []);
        const open = needing.map(canPass);
        const orSwitch = needing.map((l, i) => Boolean(open[i]) || !needsKey(l));
        return (
            this.search(ends, open) ??
            this.search(ends, orSwitch) ??
            this.search(
                ends,
                needing.map(() => true),
            )
        );
    }

    /**
     * The route from one spot to another; null when either is off the walk graphs or no way exists.
     * `canPass` is asked only about links that need something (`requires`).
     */
    plan(from: Spot, to: Spot, canPass: (l: NavLink) => boolean): Route | null {
        const start = this.areaAt(from.layer, from.world[0], from.world[2], from.world[1]);
        const goal = this.areaAt(to.layer, to.world[0], to.world[2], to.world[1]);
        if (start === null || goal === null) return null;
        const ends: Ends = {
            from: [from.world[0], from.world[2]],
            start,
            to: [to.world[0], to.world[2]],
            goal,
        };
        const seq = this.wayThrough(ends, canPass);
        if (!seq) return null;
        const needs = [
            ...new Set(
                seq.flatMap(i => {
                    const l = this.net.links[i]?.link;
                    return l?.requires && !canPass(l) && l.requiresLabel ? [l.requiresLabel] : [];
                }),
            ),
        ];
        return this.toRoute(ends, from.layer, seq, { needs, canPass });
    }

    private floorChange(l: Link, fromLayer: string, canPass: (l: NavLink) => boolean): FloorChange {
        const at = l.mid;
        const arrive = l.landing;
        const [leaving, arriving] = [this.floor(l.from), this.floor(l.to)];
        return {
            from: fromLayer,
            at: [at[0], leaving, at[1]],
            to: l.toLayer,
            arrive: [arrive[0], arriving, arrive[1]],
            direction: arriving > leaving ? 'up' : arriving < leaving ? 'down' : 'level',
            needs: !canPass(l.link) && l.link.requiresLabel ? l.link.requiresLabel : null,
        };
    }

    /* The link sequence as stretches pulled tight between jumps, and where it changes floor. */
    private pulls(
        { from, start, to }: Ends,
        layer: string,
        seq: readonly number[],
        canPass: (l: NavLink) => boolean,
    ): { pulls: Pull[]; floorChanges: FloorChange[] } {
        const pulls: Pull[] = [];
        const floorChanges: FloorChange[] = [];
        let pull: Pull = { layer, area: start, start: from, openings: [], end: to };
        let facing: XZ = from;
        for (const i of seq) {
            const l = this.net.links[i];
            if (!l) continue;
            const changesFloor = l.toLayer !== pull.layer;
            if (changesFloor) floorChanges.push(this.floorChange(l, pull.layer, canPass));
            if (l.jumps || changesFloor) {
                pulls.push({ ...pull, end: l.mid });
                facing = l.landing;
                pull = { layer: l.toLayer, area: l.to, start: facing, openings: [], end: to };
                continue;
            }
            pull.openings.push(portal(l.link, facing, this.clearance));
            facing = l.mid;
        }
        pulls.push(pull);
        return { pulls, floorChanges };
    }

    /* Each stretch's points at its areas' floors, joined into one leg per stay on a floor. */
    private toRoute(
        ends: Ends,
        layer: string,
        seq: readonly number[],
        { needs, canPass }: { needs: string[]; canPass: (l: NavLink) => boolean },
    ): Route {
        const { pulls, floorChanges } = this.pulls(ends, layer, seq, canPass);
        const legs: RouteLeg[] = [];
        for (const { layer: on, area: first, start, openings, end } of pulls) {
            let area = first;
            const points = pullTight(start, openings, end).map((p): RoutePoint => {
                area = this.areaAt(on, p[0], p[1], this.floor(area)) ?? area;
                return [p[0], this.floor(area), p[1]];
            });
            const last = legs.at(-1);
            if (last?.layer === on) last.points.push(...points);
            else legs.push({ layer: on, points });
        }
        const length = lengthOf(legs.flatMap(l => l.points));
        return { legs, length, needs, floorChanges };
    }
}
