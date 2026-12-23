import { describe, expect, it } from 'vitest';
import type { NavLink } from '@gameslate/sdk';
import { dist, type XZ } from './funnel.js';
import { linkOf, WaysTo, type Goal, type Link, type Network } from './waysTo.js';

/* A repeatable draw, so a failure is the same failure each run. */
function draws(seed: number): (n: number) => number {
    let s = seed;
    return n => {
        s = (s * 1103515245 + 12345) % 2147483648;
        return Math.floor((s / 2147483648) * n);
    };
}

const KINDS = ['walk', 'drop', 'door', 'lift', 'teleport'] as const;

/* Areas joined at random: dear ones, one-way links, teleporters and stairs among them. */
function tangle(seed: number): { net: Network; point: () => XZ; area: () => number } {
    const draw = draws(seed);
    const areas = 25;
    const point = (): XZ => [draw(1000), draw(1000)];
    const factors = Array.from({ length: areas }, () => [1, 1, 1, 4, 0.5][draw(5)] ?? 1);
    const links = Array.from({ length: 80 }, () => {
        const [a, b, dest] = [point(), point(), point()];
        const kind = KINDS[draw(KINDS.length)] ?? 'walk';
        const [from, to] = [draw(areas), draw(areas)];
        const link: NavLink = { from, to, a: [...a], b: [...b], kind, dest: [...dest] };
        return linkOf(link, from, to, ['f1', draw(4) === 0 ? 'f2' : 'f1']);
    });
    const touching = (end: (l: Link) => number) =>
        factors.map((_, area) => links.flatMap((l, i) => (end(l) === area ? [i] : [])));
    const net: Network = {
        links,
        outgoing: touching(l => l.from),
        incoming: touching(l => l.to),
        factor: area => factors[area] ?? 1,
    };
    return { net, point, area: () => draw(areas) };
}

/* What a way costs, walked link by link; it must hold together and arrive. */
function costOf(net: Network, start: Goal, goal: Goal, seq: readonly number[]): number {
    let [{ area, at }, cost] = [start, 0];
    for (const j of seq) {
        const l = net.links[j];
        if (l?.from !== area) throw new Error(`link ${j} doesn't leave area ${area}`);
        cost += dist(at, l.mid) * net.factor(area) + l.hop;
        [area, at] = [l.to, l.landing];
    }
    if (area !== goal.area) throw new Error(`arrives in area ${area}`);
    return cost + dist(at, goal.at) * net.factor(area);
}

/* The oracle: every link's cost brought down until none changes (Bellman-Ford), from the start. */
function leastCost(net: Network, start: Goal, goal: Goal, passes: (j: number) => boolean): number {
    const past = net.links.map(() => Infinity);
    const inArea = (area: number, at: XZ, l: Link) =>
        l.from === area ? dist(at, l.mid) * net.factor(area) + l.hop : Infinity;
    for (let changed = true; changed;) {
        changed = false;
        net.links.forEach((l, j) => {
            if (!passes(j)) return;
            const ways = net.links.map(
                (k, i) => (past[i] ?? Infinity) + inArea(k.to, k.landing, l),
            );
            const least = Math.min(inArea(start.area, start.at, l), ...ways);
            if (least < (past[j] ?? Infinity) - 1e-9) [past[j], changed] = [least, true];
        });
    }
    const walks = net.links.map((l, j) =>
        l.to === goal.area
            ? (past[j] ?? Infinity) + dist(l.landing, goal.at) * net.factor(goal.area)
            : Infinity,
    );
    const stay =
        start.area === goal.area ? dist(start.at, goal.at) * net.factor(goal.area) : Infinity;
    return Math.min(stay, ...walks);
}

describe('WaysTo', () => {
    it('MAP-80: finds a way as cheap as any, however many starts it was asked from before', () => {
        let [found, none] = [0, 0];
        for (let seed = 1; seed <= 30; seed++) {
            const { net, point, area } = tangle(seed);
            const goal = { area: area(), at: point() };
            const passes = (j: number) => j % 5 !== 0;
            const ways = new WaysTo(net, goal, passes);
            for (let k = 0; k < 8; k++) {
                const start = { area: area(), at: point() };
                const least = leastCost(net, start, goal, passes);
                const seq = ways.from(start.area, start.at);
                const cost = seq === null ? Infinity : costOf(net, start, goal, seq);
                expect(cost).toBeCloseTo(least, 6);
                expect((seq ?? []).every(passes)).toBe(true);
                if (seq === null) none++;
                else found++;
            }
            expect(ways.steps).toBeLessThanOrEqual(net.links.length);
        }
        expect(found).toBeGreaterThan(100);
        expect(none).toBeGreaterThan(10);
    });

    it('MAP-80: never goes through a door and back to stay where it was', () => {
        /* a door at x=0 between rooms 0 and 1, and the way on to room 2 at x=10 */
        const way = (from: number, to: number, x: number) =>
            linkOf({ from, to, a: [x, 0], b: [x, 0], kind: 'walk' }, from, to, ['f1', 'f1']);
        const net: Network = {
            links: [way(0, 1, 0), way(1, 0, 0), way(0, 2, 10)],
            outgoing: [[0, 2], [1], []],
            incoming: [[1], [0], [2]],
            factor: () => 1,
        };
        const ways = new WaysTo(net, { area: 2, at: [20, 0] }, () => true);
        /* asked from further off first, so the way out and back is known, at the same length */
        expect(ways.from(1, [-50, 0])).toEqual([1, 2]);
        expect(ways.from(1, [0, 0])).toEqual([1, 2]);
        expect(ways.from(0, [-50, 0])).toEqual([2]);
        expect(ways.from(0, [0, 0])).toEqual([2]);
    });
});
