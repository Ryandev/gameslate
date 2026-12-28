import type { RoutePoint } from './navMap.js';

/*
 * The way you came through lights up (MAP-450): after a tap on a floor's tag, the tag at the other
 * end of that way on the new floor. Found from the links alone, by the floors they join and where
 * they are, never by a game's ids: a way on the new floor that leads back to the floor just left,
 * the nearest to where the tapped way came out.
 */

/** A way off the new floor: the floor it leads to, and every place it stands (a merged tag has
 * several). */
export interface Way {
    to: string;
    points: readonly RoutePoint[];
}

/** The tap: the floor it left, the floor it shows, and where it comes out there. */
export interface Taken {
    from: string;
    to: string;
    arrive: RoutePoint;
}

const distance = (a: RoutePoint, b: RoutePoint): number =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The place of the way back, or none: a way with no way back, or a tap that stays on its floor. */
export function pairedEnd(taken: Taken, ways: readonly Way[]): RoutePoint | null {
    if (taken.from === taken.to) return null;
    let best: RoutePoint | null = null;
    for (const way of ways) {
        if (way.to !== taken.from) continue;
        for (const point of way.points) {
            if (best === null || distance(point, taken.arrive) < distance(best, taken.arrive))
                best = point;
        }
    }
    return best;
}
