/*
 * Grouping nearby pins into count bubbles at overview zoom (issue #12). Pure: points are in the
 * map's viewBox units, already projected for the current view; the radius is in the same units.
 */

export interface PinPoint {
    id: string;
    u: number;
    v: number;
    /** never grouped: spotlit, secrets, keys, the way in and out */
    keep: boolean;
}

export interface PinCluster {
    ids: string[];
    /** the members' centroid */
    u: number;
    v: number;
}

/* Pins group below this zoom (the player can change it in Map Options); at the minimum, 1×,
 * the map never zooms out far enough, so grouping is off. */
export const GROUP_BELOW_ZOOM = { default: 2, min: 1, max: 4, step: 0.25 };
/* A tap on a group zooms this much past the threshold, so its pins show apart. */
const GROUP_TAP_MARGIN = 1.1;

/** How far a tap on a group zooms in: past `belowZoom`, so the group opens up. */
export const groupTapZoom = (belowZoom: number) => belowZoom * GROUP_TAP_MARGIN;

/* Fewer pins than this close together stay as they are. */
export const MIN_CLUSTER_SIZE = 3;

const cellOf = (x: number, size: number) => Math.floor(x / size);
const cellKey = (cx: number, cy: number) => `${cx},${cy}`;

/** The groupable points by radius-sized cell, so neighbours are looked up in nine cells. */
function bucket(points: readonly PinPoint[], radius: number): Map<string, PinPoint[]> {
    const grid = new Map<string, PinPoint[]>();
    for (const p of points) {
        if (p.keep) continue;
        const k = cellKey(cellOf(p.u, radius), cellOf(p.v, radius));
        const cell = grid.get(k);
        if (cell) cell.push(p);
        else grid.set(k, [p]);
    }
    return grid;
}

/** Ungrouped points within `radius` of p (p included). */
function neighboursOf(
    p: PinPoint,
    grid: Map<string, PinPoint[]>,
    radius: number,
    grouped: Set<string>,
): PinPoint[] {
    const cx = cellOf(p.u, radius);
    const cy = cellOf(p.v, radius);
    const near = [-1, 0, 1].flatMap(dx =>
        [-1, 0, 1].flatMap(dy => grid.get(cellKey(cx + dx, cy + dy)) ?? []),
    );
    return near.filter(
        q => !grouped.has(q.id) && (q.u - p.u) ** 2 + (q.v - p.v) ** 2 <= radius * radius,
    );
}

const centroid = (members: readonly PinPoint[]) => ({
    u: members.reduce((s, m) => s + m.u, 0) / members.length,
    v: members.reduce((s, m) => s + m.v, 0) / members.length,
});

/**
 * Greedy grouping: each pin not yet grouped takes every ungrouped neighbour within `radius`; a
 * group of at least MIN_CLUSTER_SIZE becomes a bubble. Input order decides ties, so the result is
 * stable.
 */
export function clusterPins(points: readonly PinPoint[], radius: number): PinCluster[] {
    if (!(radius > 0)) return [];
    const grid = bucket(points, radius);
    const grouped = new Set<string>();
    const clusters: PinCluster[] = [];
    for (const p of points) {
        if (p.keep || grouped.has(p.id)) continue;
        const members = neighboursOf(p, grid, radius, grouped);
        if (members.length < MIN_CLUSTER_SIZE) continue;
        for (const m of members) grouped.add(m.id);
        clusters.push({ ids: members.map(m => m.id), ...centroid(members) });
    }
    return clusters;
}

/** A group and where its bubble is drawn: its centroid, or a spot clear of the kept pins. */
export interface PlacedCluster extends PinCluster {
    drawn: { u: number; v: number };
}

/* Rings searched around a covered centroid, in clearances, and points per ring. */
const RING_STEPS = [0.5, 1, 1.5, 2];
const RING_POINTS = 16;
const DISTANCE_ROUNDING = 1e6;
/* enough for the few that ever lie together to settle */
const SPREAD_PASSES = 4;

type Point = { u: number; v: number };

const distance = (a: Point, b: Point) => Math.hypot(a.u - b.u, a.v - b.v);

/** Where a bubble at `c` might go: straight away from each pin it covers, then rings around it
 * (from straight up, clockwise), nearest first. */
function candidateSpots(c: Point, covered: readonly Point[], clearance: number): Point[] {
    const pushed = covered.map(p => {
        const d = distance(c, p);
        return d > 0
            ? { u: p.u + ((c.u - p.u) / d) * clearance, v: p.v + ((c.v - p.v) / d) * clearance }
            : { u: p.u, v: p.v - clearance };
    });
    const rings = RING_STEPS.flatMap(step =>
        Array.from({ length: RING_POINTS }, (_, i) => {
            const angle = (2 * Math.PI * i) / RING_POINTS;
            const r = step * clearance;
            return { u: c.u + r * Math.sin(angle), v: c.v - r * Math.cos(angle) };
        }),
    );
    /* rounded, so points on one ring tie and keep their clockwise order despite float noise */
    const near = (p: Point) => Math.round(distance(p, c) * DISTANCE_ROUNDING);
    return [...pushed, ...rings].sort((a, b) => near(a) - near(b));
}

/**
 * Where to draw each bubble so its count doesn't cover a pin that is never grouped (a secret, a
 * key): its centroid when that is `clearance` from every such pin, else the nearest spot that is,
 * searched out to twice the clearance. With none (kept pins all around), it stays on its
 * centroid, under the kept pins, which draw on top. The centroid itself is kept, for a tap.
 */
export function clearOfPins(
    clusters: readonly PinCluster[],
    pins: readonly Point[],
    clearance: number,
): PlacedCluster[] {
    const clears = (spot: Point) => pins.every(p => distance(spot, p) >= clearance);
    return clusters.map(cluster => {
        const covered = pins.filter(p => distance(cluster, p) < clearance);
        if (covered.length === 0) return { ...cluster, drawn: { u: cluster.u, v: cluster.v } };
        const spot = candidateSpots(cluster, covered, clearance).find(clears);
        return { ...cluster, drawn: spot ?? { u: cluster.u, v: cluster.v } };
    });
}

/**
 * Where to draw each point so its mark covers no other's: two nearer than `apart` move away from
 * each other along their line, half the lack each, a few passes for a knot of them. Returns only
 * the points that move; two on one spot part sideways.
 */
export function spreadApart(
    points: ReadonlyArray<Point & { id: string }>,
    apart: number,
): ReadonlyMap<string, Point> {
    const drawn = points.map(p => ({ id: p.id, u: p.u, v: p.v, moved: false }));
    for (let pass = 0; pass < SPREAD_PASSES; pass++) {
        for (const [i, a] of drawn.entries()) {
            for (const b of drawn.slice(i + 1)) {
                const d = distance(a, b);
                if (d >= apart) continue;
                const push = (apart - d) / 2;
                const du = d > 0 ? ((b.u - a.u) / d) * push : push;
                const dv = d > 0 ? ((b.v - a.v) / d) * push : 0;
                Object.assign(a, { u: a.u - du, v: a.v - dv, moved: true });
                Object.assign(b, { u: b.u + du, v: b.v + dv, moved: true });
            }
        }
    }
    return new Map(drawn.filter(p => p.moved).map(p => [p.id, { u: p.u, v: p.v }]));
}
