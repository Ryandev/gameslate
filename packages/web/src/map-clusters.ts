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

/**
 * Moves a bubble that sits on a pin that is never grouped (a secret, a key) out to `clearance`
 * from it, straight away from the pin (up when they coincide), so the count doesn't cover the pin
 * that matters most. One pass, in pin order.
 */
export function clearOfPins(
    clusters: readonly PinCluster[],
    pins: readonly { u: number; v: number }[],
    clearance: number,
): PinCluster[] {
    return clusters.map(cluster => {
        let { u, v } = cluster;
        for (const p of pins) {
            const du = u - p.u;
            const dv = v - p.v;
            const dist = Math.hypot(du, dv);
            if (dist >= clearance) continue;
            u = dist > 0 ? p.u + (du / dist) * clearance : p.u;
            v = dist > 0 ? p.v + (dv / dist) * clearance : p.v - clearance;
        }
        return { ...cluster, u, v };
    });
}
