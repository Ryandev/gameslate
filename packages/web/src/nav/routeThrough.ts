import type { NavLink } from '@gameslate/sdk';
import type { NavMap, Route, RouteLeg, Spot } from './navMap.js';

/*
 * A route through several stops in turn (the player, then each waypoint): each stretch follows
 * the walk graphs, up and down floors; one the graphs can't route (a stop off the walkable map)
 * goes straight, on the floor it starts from, without spoiling the rest.
 */

/* Add a stretch's legs, continuing the last leg when the stretch starts on its floor. */
function joinLegs(into: RouteLeg[], legs: readonly RouteLeg[]): void {
    for (const [k, leg] of legs.entries()) {
        const last = into.at(-1);
        if (k === 0 && last?.layer === leg.layer) last.points.push(...leg.points.slice(1));
        else into.push({ layer: leg.layer, points: [...leg.points] });
    }
}

export function routeThrough(
    nav: NavMap,
    canPass: (l: NavLink) => boolean,
    stops: readonly Spot[],
): Route | null {
    const out: Route = { legs: [], length: 0, needs: [], floorChanges: [] };
    for (let k = 1; k < stops.length; k++) {
        const [from, to] = [stops[k - 1], stops[k]];
        if (!from || !to) continue;
        const stretch = nav.plan(from, to, canPass) ?? {
            legs: [{ layer: from.layer, points: [[...from.world], [...to.world]] }],
            length: Math.hypot(to.world[0] - from.world[0], to.world[2] - from.world[2]),
            needs: [],
            floorChanges: [],
        };
        joinLegs(out.legs, stretch.legs);
        out.length += stretch.length;
        out.needs = [...new Set([...out.needs, ...stretch.needs])];
        out.floorChanges.push(...stretch.floorChanges);
    }
    return out.legs.length > 0 ? out : null;
}

/** The route's first point moved to where the player is now (between re-plans). */
export function startingAt(route: Route, at: readonly [number, number, number]): Route {
    const [first, ...rest] = route.legs;
    if (!first) return route;
    return { ...route, legs: [{ ...first, points: [[...at], ...first.points.slice(1)] }, ...rest] };
}

/** Where the route turns next: its second point, or where it changes floor when that's sooner. */
export function nextTurn(route: Route): readonly [number, number, number] | undefined {
    return route.legs[0]?.points[1] ?? route.floorChanges[0]?.at;
}
