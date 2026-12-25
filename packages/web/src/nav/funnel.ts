import type { NavLink } from '@gameslate/sdk';

/*
 * Pulling a route tight through a row of openings (the funnel algorithm), so it reads like a walk,
 * not a zigzag. Points are world (x, z).
 */

export type XZ = readonly [number, number];

/* Keep the line off the walls: openings are narrowed by about a player's radius at each end
 * (16 is in the units of a game measured in map units), but by no more than this share of the
 * opening, so a game measured in metres isn't pulled to every doorway's midpoint. */
const CLEARANCE = 16;
const MAX_CLEARANCE_SHARE = 0.25;

export const dist = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const mid = (l: NavLink): XZ => [(l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2];
const cross = (o: XZ, a: XZ, b: XZ) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** An opening narrowed by the clearance, oriented left/right for walking from `from`. */
export function portal(l: NavLink, from: XZ): [XZ, XZ] {
    const len = dist(l.a, l.b);
    const t = len > 0 ? Math.min(CLEARANCE / len, MAX_CLEARANCE_SHARE) : 0.5;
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
    /* the funnel can already have taken the goal as its last corner (but a stretch keeps two
     * points, even one that starts on its goal) */
    const last = path.at(-1);
    if (path.length < 2 || !last || last[0] !== goal[0] || last[1] !== goal[1]) path.push(goal);
    return path;
}
