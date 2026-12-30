import type { MapLandmark, NavLink, PinCategory, Position3D } from '@mabelguide/sdk';
import type { NavMap, Spot } from './navMap.js';
import { orderStops } from './order.js';

/*
 * "Route all <category>": one route through every remaining pin like the tapped one, in the order
 * that walks least (walking distances from the navigation graph when there is one).
 */

/* Ordering costs a route plan per pair of stops; beyond this many, take the nearest. */
const MAX_STOPS = 24;

interface Stop {
    pin: MapLandmark | null;
    at: Spot;
}

export function routeAllFor(args: {
    pin: MapLandmark | undefined;
    /** the pins still to get on this floor (shown, not yet done) */
    open: readonly MapLandmark[];
    /** the floor shown (the pins'), and the one the player is on */
    floors: { shown: string; player: string };
    categories: readonly PinCategory[];
    nav: NavMap | null;
    canPass: (l: NavLink) => boolean;
    from: Position3D | null;
    onRoute: (pins: MapLandmark[], label: string) => void;
}): { label: string; count: number; onRoute: () => void } | null {
    const { pin, nav, from } = args;
    const category = args.categories.find(c => c.id === pin?.category);
    if (!pin || !category) return null;
    const siblings = args.open.filter(p => p.category === category.id);
    if (siblings.length < 2) return null;
    const onRoute = () => {
        const { floors } = args;
        const start: Stop = {
            pin: null,
            at: from
                ? { layer: floors.player, world: [from.x, from.y, from.z] }
                : { layer: floors.shown, world: pin.world },
        };
        const straight = (a: Stop, b: Stop) =>
            Math.hypot(a.at.world[0] - b.at.world[0], a.at.world[2] - b.at.world[2]);
        const walk = (a: Stop, b: Stop) =>
            nav?.plan(a.at, b.at, args.canPass)?.length ?? straight(a, b);
        const stops = siblings
            .map((p): Stop => ({ pin: p, at: { layer: floors.shown, world: p.world } }))
            .sort((a, b) => straight(start, a) - straight(start, b))
            .slice(0, MAX_STOPS);
        const ordered = orderStops(start, stops, walk).flatMap(s => (s.pin ? [s.pin] : []));
        args.onRoute(ordered, `All ${category.label}`);
    };
    return { label: category.label, count: siblings.length, onRoute };
}
