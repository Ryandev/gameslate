import type { NavGraph, NavLink } from '@gameslate/sdk';

/*
 * Routing over a pack's navigation graph (sdk NavGraph), in the browser: which area a point is in,
 * the cheapest way between two points through the areas' openings (A*), and a path pulled tight
 * through those openings (the funnel algorithm) so it reads like a walk, not a zigzag.
 * Points are world (x, z); heights come from the areas' floors.
 */

export type XZ = readonly [number, number];
/** A route point in world space: x, height, z. */
export type RoutePoint = [number, number, number];

export interface Route {
    points: RoutePoint[];
    /** walking distance along the route, in world units */
    length: number;
    /** what the route needs that the player doesn't have (only when no route works without it) */
    needs: string[];
}

/* Keep the line off the walls: openings are narrowed by about a player's radius at each end. */
const CLEARANCE = 16;

const dist = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (l: NavLink): XZ => [(l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2];
const cross = (o: XZ, a: XZ, b: XZ) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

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

/** A small binary min-heap of node ids by priority. */
class Heap {
    private readonly ids: number[] = [];
    private readonly prio: number[] = [];

    get size(): number {
        return this.ids.length;
    }

    private less(i: number, j: number): boolean {
        return (this.prio[i] ?? Infinity) < (this.prio[j] ?? Infinity);
    }

    private swap(i: number, j: number): void {
        [this.ids[i], this.ids[j]] = [this.ids[j] ?? 0, this.ids[i] ?? 0];
        [this.prio[i], this.prio[j]] = [this.prio[j] ?? 0, this.prio[i] ?? 0];
    }

    push(id: number, p: number): void {
        this.ids.push(id);
        this.prio.push(p);
        for (let i = this.ids.length - 1; i > 0 && this.less(i, (i - 1) >> 1); i = (i - 1) >> 1) {
            this.swap(i, (i - 1) >> 1);
        }
    }

    pop(): number | undefined {
        const top = this.ids[0];
        const last = this.ids.length - 1;
        this.swap(0, last);
        this.ids.pop();
        this.prio.pop();
        for (let i = 0; ;) {
            const l = 2 * i + 1;
            const r = l + 1;
            let m = i;
            if (l < this.ids.length && this.less(l, m)) m = l;
            if (r < this.ids.length && this.less(r, m)) m = r;
            if (m === i) break;
            this.swap(i, m);
            i = m;
        }
        return top;
    }
}

/** An opening narrowed by the clearance, oriented left/right for walking from `from`. */
function portal(l: NavLink, from: XZ): [XZ, XZ] {
    const len = dist(l.a, l.b);
    const t = len > 2 * CLEARANCE ? CLEARANCE / len : 0.5;
    const a: XZ = [l.a[0] + (l.b[0] - l.a[0]) * t, l.a[1] + (l.b[1] - l.a[1]) * t];
    const b: XZ = [l.b[0] + (l.a[0] - l.b[0]) * t, l.b[1] + (l.a[1] - l.b[1]) * t];
    return cross(from, a, b) < 0 ? [b, a] : [a, b];
}

/** The funnel algorithm: the shortest line from `start` to `goal` through each opening in turn. */
export function pullTight(start: XZ, openings: ReadonlyArray<[XZ, XZ]>, goal: XZ): XZ[] {
    const portals: Array<[XZ, XZ]> = [...openings, [goal, goal]];
    const path: XZ[] = [start];
    let apex = start;
    let [left, right] = portals[0] ?? [goal, goal];
    let li = 0;
    let ri = 0;
    for (let i = 1; i < portals.length; i++) {
        const [l, r] = portals[i] ?? [goal, goal];
        if (cross(apex, right, r) <= 0) {
            if (apex === right || cross(apex, left, r) > 0) {
                right = r;
                ri = i;
            } else {
                path.push(left);
                apex = left;
                i = li;
                [left, right] = [apex, apex];
                li = ri = i;
                continue;
            }
        }
        if (cross(apex, left, l) >= 0) {
            if (apex === left || cross(apex, right, l) < 0) {
                left = l;
                li = i;
            } else {
                path.push(right);
                apex = right;
                i = ri;
                [left, right] = [apex, apex];
                li = ri = i;
                continue;
            }
        }
    }
    path.push(goal);
    return path;
}

/** A route's two points and the areas they're in. */
interface Ends {
    from: XZ;
    start: number;
    to: XZ;
    goal: number;
}

/** A stretch of route between teleports: from a point, through openings, to a point. */
interface Leg {
    start: XZ;
    openings: Array<[XZ, XZ]>;
    end: XZ;
}

export class NavMap {
    private readonly outgoing: number[][];
    private readonly boxes: Array<[number, number, number, number]>;
    private readonly hasTeleports: boolean;

    constructor(private readonly graph: NavGraph) {
        this.outgoing = graph.areas.map(() => []);
        graph.links.forEach((l, i) => this.outgoing[l.from]?.push(i));
        this.boxes = graph.areas.map(a => {
            const xs = a.loops.flatMap(l => l.filter((_, i) => i % 2 === 0));
            const zs = a.loops.flatMap(l => l.filter((_, i) => i % 2 === 1));
            return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
        });
        this.hasTeleports = graph.links.some(l => l.kind === 'teleport');
    }

    /** The area a point is in, or null (outside the map, or inside a wall). */
    areaAt(x: number, z: number): number | null {
        for (let i = 0; i < this.graph.areas.length; i++) {
            const box = this.boxes[i];
            if (!box || x < box[0] || z < box[1] || x > box[2] || z > box[3]) continue;
            const loops = this.graph.areas[i]?.loops ?? [];
            if (loops.reduce((inside, loop) => (insideLoop(loop, x, z) ? !inside : inside), false))
                return i;
        }
        return null;
    }

    private floor(area: number): number {
        return this.graph.areas[area]?.floor ?? 0;
    }

    private factor(area: number): number {
        return this.graph.areas[area]?.costFactor ?? 1;
    }

    /** Where the player stands after crossing a link (a teleporter moves them). */
    private landing(i: number): XZ {
        const l = this.graph.links[i];
        if (!l) return [0, 0];
        return l.kind === 'teleport' && l.dest ? l.dest : mid(l);
    }

    /* A* over links (standing just past each opening); the goal is node `links.length`. */
    private search(
        { from, start, to, goal: goalArea }: Ends,
        canPass: (l: NavLink) => boolean,
    ): number[] | null {
        const links = this.graph.links;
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
                if (l && canPass(l))
                    relax(j, cost + dist(at, mid(l)) * this.factor(area), via, this.landing(j));
            }
        };
        expand(start, from, 0, -1);
        while (open.size > 0) {
            const node = open.pop();
            if (node === undefined) break;
            if (node === GOAL) {
                const seq: number[] = [];
                for (let n = prev.get(GOAL) ?? -1; n !== -1; n = prev.get(n) ?? -1) seq.unshift(n);
                return seq;
            }
            const l = links[node];
            if (l) expand(l.to, this.landing(node), g.get(node) ?? 0, node);
        }
        return null;
    }

    /** The route from one point to another; null when either point is off the map or no way exists. */
    plan(from: XZ, to: XZ, canPass: (l: NavLink) => boolean): Route | null {
        const start = this.areaAt(from[0], from[1]);
        const goal = this.areaAt(to[0], to[1]);
        if (start === null || goal === null) return null;
        const ends: Ends = { from, start, to, goal };
        let seq = this.search(ends, canPass);
        let needs: string[] = [];
        if (!seq) {
            seq = this.search(ends, () => true);
            if (!seq) return null;
            needs = [
                ...new Set(
                    seq.flatMap(i => {
                        const l = this.graph.links[i];
                        return l && !canPass(l) && l.requiresLabel ? [l.requiresLabel] : [];
                    }),
                ),
            ];
        }
        return this.toRoute(ends, seq, needs);
    }

    /* The link sequence as points: pulled tight between teleports, each at its area's floor. */
    private toRoute({ from, start, to }: Ends, seq: readonly number[], needs: string[]): Route {
        const legs: Leg[] = [];
        let leg: Leg = { start: from, openings: [], end: to };
        let facing: XZ = from;
        for (const i of seq) {
            const l = this.graph.links[i];
            if (!l) continue;
            if (l.kind === 'teleport' && l.dest) {
                legs.push({ ...leg, end: mid(l) });
                leg = { start: l.dest, openings: [], end: to };
                facing = l.dest;
                continue;
            }
            leg.openings.push(portal(l, facing));
            facing = mid(l);
        }
        legs.push(leg);
        const points: RoutePoint[] = [];
        let area = start;
        for (const { start: s, openings, end } of legs) {
            for (const p of pullTight(s, openings, end)) {
                area = this.areaAt(p[0], p[1]) ?? area;
                points.push([p[0], this.floor(area), p[1]]);
            }
        }
        const length = points.reduce((sum, p, k) => {
            const q = points[k - 1];
            return q ? sum + Math.hypot(p[0] - q[0], p[2] - q[2]) : sum;
        }, 0);
        return { points, length, needs };
    }
}
