import {
    collectReferences,
    navGraphFaults,
    navGraphFaultText,
    type NavArea,
    type NavGraph,
    type NavGraphFault,
    type NavLink,
} from '@gameslate/sdk';
import { dist, mid, portal, pullTight, type XZ } from './funnel.js';
import { Heap } from './heap.js';

/*
 * Routing over a place's navigation graphs (sdk NavGraph, one per map floor), in the browser:
 * which area a point is in, the cheapest way between two points through the areas' openings and
 * up or down the links between floors (A*), and a path pulled tight through those openings.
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

/** A link with its ends as indexes into all floors' areas. */
interface Link {
    link: NavLink;
    from: number;
    to: number;
    toLayer: string;
    /** it moves the player elsewhere than its opening: a teleporter, or stairs to another floor */
    jumps: boolean;
    /** a plain walk into an area whose every way out is a plain walk back where it came from */
    deadEnd: boolean;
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

const needsItem = (l: NavLink) => !!l.requires && collectReferences(l.requires).items.length > 0;

/** A place's walk graphs with links that lead nowhere (MAP-14): routing can't use them. */
export class NavGraphsUnfit extends Error {
    constructor(readonly faults: readonly NavGraphFault[]) {
        super(`the walk graphs don't fit together (${faults.map(navGraphFaultText).join('; ')})`);
        this.name = 'NavGraphsUnfit';
    }
}

export class NavMap {
    private readonly areas: Area[] = [];
    private readonly links: Link[] = [];
    private readonly outgoing: number[][];
    private readonly hasTeleports: boolean;
    /** links the last search expanded (what a search costs; the tests hold it down) */
    lastSearchSteps = 0;

    /** Throws, naming the floor, when a link leads to an area or a floor that isn't there. */
    constructor(graphs: Readonly<Record<string, NavGraph>>) {
        const faults = navGraphFaults(graphs);
        if (faults.length > 0) throw new NavGraphsUnfit(faults);
        const offset = new Map<string, number>();
        for (const [layer, graph] of Object.entries(graphs)) {
            offset.set(layer, this.areas.length);
            for (const area of graph.areas) this.areas.push({ layer, area, box: boxOf(area) });
        }
        for (const [layer, graph] of Object.entries(graphs)) {
            for (const link of graph.links) {
                const toLayer = link.toLayer ?? layer;
                this.links.push({
                    link,
                    from: (offset.get(layer) ?? 0) + link.from,
                    to: (offset.get(toLayer) ?? 0) + link.to,
                    toLayer,
                    jumps: (link.kind === 'teleport' || toLayer !== layer) && Boolean(link.dest),
                    deadEnd: false,
                });
            }
        }
        this.outgoing = this.areas.map(() => []);
        this.links.forEach((l, i) => this.outgoing[l.from]?.push(i));
        const plain = (l: Link) => !l.jumps && l.link.kind !== 'teleport';
        for (const l of this.links) {
            l.deadEnd =
                plain(l) &&
                (this.outgoing[l.to] ?? []).every(k => {
                    const back = this.links[k];
                    return back !== undefined && plain(back) && back.to === l.from;
                });
        }
        this.hasTeleports = this.links.some(l => l.link.kind === 'teleport');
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

    private factor(area: number): number {
        return this.areas[area]?.area.costFactor ?? 1;
    }

    /** Where the player stands after crossing a link (a teleporter or stairs move them). */
    private landing(l: Link): XZ {
        return l.jumps && l.link.dest ? l.link.dest : mid(l.link);
    }

    /* Walking the stairs to where they arrive costs their length; a teleporter costs nothing. */
    private hop(l: Link): number {
        return l.link.kind === 'teleport' ? 0 : dist(mid(l.link), this.landing(l));
    }

    /* A* over links (standing just past each opening); the goal is node `links.length`. */
    private search(
        { from, start, to, goal: goalArea }: Ends,
        canPass: (l: NavLink) => boolean,
    ): number[] | null {
        const links = this.links;
        const GOAL = links.length;
        const g = new Map<number, number>();
        const prev = new Map<number, number>();
        const open = new Heap();
        const h = (p: XZ) => (this.hasTeleports ? 0 : dist(p, to));
        const relax = (node: number, cost: number, via: number, at: XZ) => {
            if (cost >= (g.get(node) ?? Infinity)) return;
            g.set(node, cost);
            prev.set(node, via);
            open.push(node, cost + (node === GOAL ? 0 : h(at)));
        };
        const expand = (area: number, at: XZ, cost: number, via: number) => {
            if (area === goalArea) relax(GOAL, cost + dist(at, to) * this.factor(area), via, to);
            for (const j of this.outgoing[area] ?? []) {
                const l = links[j];
                /* a dead end is worth entering only for the goal in it */
                if (!l || !canPass(l.link) || (l.deadEnd && l.to !== goalArea)) continue;
                const walk = dist(at, mid(l.link)) * this.factor(area) + this.hop(l);
                relax(j, cost + walk, via, this.landing(l));
            }
        };
        /* a node queued dearer and then cheaper comes off twice: expand it once per cost */
        const expanded = new Map<number, number>();
        this.lastSearchSteps = 0;
        expand(start, from, 0, -1);
        while (open.size > 0) {
            const node = open.pop();
            if (node === undefined) break;
            const cost = g.get(node) ?? 0;
            if (node !== GOAL && cost >= (expanded.get(node) ?? Infinity)) continue;
            expanded.set(node, cost);
            this.lastSearchSteps++;
            if (node === GOAL) {
                const seq: number[] = [];
                for (let n = prev.get(GOAL) ?? -1; n !== -1; n = prev.get(n) ?? -1) seq.unshift(n);
                return seq;
            }
            const l = links[node];
            if (l) expand(l.to, this.landing(l), cost, node);
        }
        return null;
    }

    /** The route from one spot to another; null when either is off the walk graphs or no way exists. */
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
        let seq = this.search(ends, canPass);
        let needs: string[] = [];
        if (!seq) {
            /* what a switch or a flag asks is tried before what a key asks */
            seq =
                this.search(ends, l => canPass(l) || !needsItem(l)) ??
                this.search(ends, () => true);
            if (!seq) return null;
            needs = [
                ...new Set(
                    seq.flatMap(i => {
                        const l = this.links[i]?.link;
                        return l && !canPass(l) && l.requiresLabel ? [l.requiresLabel] : [];
                    }),
                ),
            ];
        }
        return this.toRoute(ends, from.layer, seq, { needs, canPass });
    }

    private floorChange(l: Link, fromLayer: string, canPass: (l: NavLink) => boolean): FloorChange {
        const at = mid(l.link);
        const arrive = this.landing(l);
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
            const l = this.links[i];
            if (!l) continue;
            const changesFloor = l.toLayer !== pull.layer;
            if (changesFloor) floorChanges.push(this.floorChange(l, pull.layer, canPass));
            if (l.jumps || changesFloor) {
                pulls.push({ ...pull, end: mid(l.link) });
                facing = this.landing(l);
                pull = { layer: l.toLayer, area: l.to, start: facing, openings: [], end: to };
                continue;
            }
            pull.openings.push(portal(l.link, facing));
            facing = mid(l.link);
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
