import type { NavLink } from '@gameslate/sdk';
import { dist, mid, type XZ } from './funnel.js';
import { Heap } from './heap.js';

/*
 * The cheapest way on to one goal from anywhere, worked out backwards from the goal and kept: the
 * player moves while the goal stays put, so a re-plan reads the answer and searches only the
 * ground it hasn't reached yet (MAP-80).
 */

/** A link with its ends as indexes into all floors' areas, and what crossing it does. */
export interface Link {
    link: NavLink;
    from: number;
    to: number;
    toLayer: string;
    /** it moves the player elsewhere than its opening: a teleporter, or stairs to another floor */
    jumps: boolean;
    /** the opening's middle, which costs are measured to */
    mid: XZ;
    /** where the player stands after crossing it */
    landing: XZ;
    /** what crossing it costs: the stairs' length; next to nothing otherwise */
    hop: number;
}

/* What any crossing costs: too little to choose a longer way for, but enough that a way never
 * goes through a door and back when it could have stayed. */
const CROSSING = 1e-6;

/** The link's crossing worked out once, for the search to read. */
export function linkOf(link: NavLink, from: number, to: number, floors: [string, string]): Link {
    const [layer, toLayer] = floors;
    const jumps = (link.kind === 'teleport' || toLayer !== layer) && Boolean(link.dest);
    const middle = mid(link);
    const landing = jumps && link.dest ? link.dest : middle;
    const hop = CROSSING + (link.kind === 'teleport' ? 0 : dist(middle, landing));
    return { link, from, to, toLayer, jumps, mid: middle, landing, hop };
}

/** The areas and links a search runs over. */
export interface Network {
    links: readonly Link[];
    /** each area's links out, and in, as indexes into `links` */
    outgoing: ReadonlyArray<readonly number[]>;
    incoming: ReadonlyArray<readonly number[]>;
    /** what walking in an area costs, as times the distance */
    factor: (area: number) => number;
}

/** Where a search goes: a point, and the area it's in. */
export interface Goal {
    area: number;
    at: XZ;
}

/* After a link comes the goal itself, or nothing known yet. */
const AT_GOAL = -1;

export class WaysTo {
    /** links settled so far: each one once at most, however many plans ask */
    steps = 0;
    /** by link: the cost from its far side to the goal, and the link after it */
    private readonly cost: Float64Array;
    private readonly next: Int32Array;
    private readonly settled: Uint8Array;
    private readonly open = new Heap();

    constructor(
        private readonly net: Network,
        private readonly goal: Goal,
        private readonly passes: (link: number) => boolean,
    ) {
        this.cost = new Float64Array(net.links.length).fill(Infinity);
        this.next = new Int32Array(net.links.length).fill(AT_GOAL);
        this.settled = new Uint8Array(net.links.length);
        this.reach(goal.area, goal.at, 0, AT_GOAL);
    }

    /* Every link into an area can go on from there to a point in it, at that point's cost. */
    private reach(area: number, at: XZ, onward: number, via: number): void {
        const factor = this.net.factor(area);
        for (const j of this.net.incoming[area] ?? []) {
            const l = this.net.links[j];
            if (!l || this.settled[j] || !this.passes(j)) continue;
            const cost = dist(l.landing, at) * factor + onward;
            if (cost >= (this.cost[j] ?? Infinity)) continue;
            this.cost[j] = cost;
            this.next[j] = via;
            this.open.push(j, cost);
        }
    }

    /* Take the nearest link to the goal off the queue, and reach back from it. */
    private step(): void {
        const j = this.open.pop();
        const l = j === undefined ? undefined : this.net.links[j];
        if (j === undefined || !l) return;
        this.steps++;
        this.settled[j] = 1;
        this.reach(l.from, l.mid, l.hop + (this.cost[j] ?? Infinity), j);
    }

    /** The links the cheapest way from a point takes, in order; null when there's no way. */
    from(area: number, at: XZ): number[] | null {
        const factor = this.net.factor(area);
        const ways = (this.net.outgoing[area] ?? []).flatMap(j => {
            const l = this.net.links[j];
            return l && this.passes(j) ? [{ j, walk: dist(at, l.mid) * factor + l.hop }] : [];
        });
        const direct = area === this.goal.area ? dist(at, this.goal.at) * factor : Infinity;
        const best = () => {
            let [cost, first] = [direct, AT_GOAL];
            for (const { j, walk } of ways) {
                const whole = walk + (this.cost[j] ?? Infinity);
                if (whole < cost) [cost, first] = [whole, j];
            }
            return { cost, first };
        };
        /* what's still queued costs its own way to the goal at least, before the walk to it */
        while (this.open.least < best().cost) this.step();
        const { cost, first } = best();
        if (cost === Infinity) return null;
        const seq: number[] = [];
        for (let j = first; j !== AT_GOAL; j = this.next[j] ?? AT_GOAL) seq.push(j);
        return seq;
    }
}
