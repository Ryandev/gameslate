import type { MapLayer, MapTrail, NavLink } from '@mabelguide/sdk';
import { waypointLayer } from '../map/map-focus.js';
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

/** The player, then each of the trail's stops on its floor (waypointLayer, else the player's). */
export function routeStops(
    trail: MapTrail,
    at: readonly [number, number, number],
    { nav, layers, player }: { nav: NavMap; layers: readonly MapLayer[]; player: MapLayer },
): Spot[] {
    const stops = trail.waypoints
        .filter(wp => wp.label !== 'Start')
        .map(wp => ({ layer: waypointLayer(wp, layers, player, nav).id, world: wp.world }));
    return [{ layer: player.id, world: at }, ...stops];
}

/* A stretch the walk graphs can't route goes straight, drawn on both its floors when they differ
 * (a place whose graphs don't join its floors still shows the line on the destination's). */
function straight(from: Spot, to: Spot): Route {
    const points: RouteLeg['points'] = [[...from.world], [...to.world]];
    const floors = from.layer === to.layer ? [from.layer] : [from.layer, to.layer];
    return {
        legs: floors.map(layer => ({ layer, points: points.map(p => [...p]) })),
        length: Math.hypot(to.world[0] - from.world[0], to.world[2] - from.world[2]),
        needs: [],
        floorChanges: [],
    };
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
        const stretch = nav.plan(from, to, canPass) ?? straight(from, to);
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

/** Where the route turns next: its first leg's second point, which is at the latest the stairs or
 * door where it leaves the player's floor (every leg has two points or more). */
export function nextTurn(route: Route): readonly [number, number, number] | undefined {
    return route.legs[0]?.points[1];
}
