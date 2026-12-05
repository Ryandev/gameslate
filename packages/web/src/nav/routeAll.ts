import type { MapLandmark, NavLink, PinCategory, Position3D } from '@gameslate/sdk';
import type { NavMap } from './navMap.js';
import { orderStops } from './order.js';

/*
 * "Route all <category>": one route through every remaining pin like the tapped one, in the order
 * that walks least (walking distances from the navigation graph when there is one).
 */

/* Ordering costs a route plan per pair of stops; beyond this many, take the nearest. */
const MAX_STOPS = 24;

interface Stop {
    pin: MapLandmark | null;
    xz: readonly [number, number];
}

export function routeAllFor(args: {
    pin: MapLandmark | undefined;
    /** the pins still to get on this floor (shown, not yet done) */
    open: readonly MapLandmark[];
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
        const start: Stop = {
            pin: null,
            xz: from ? [from.x, from.z] : [pin.world[0], pin.world[2]],
        };
        const straight = (a: Stop, b: Stop) => Math.hypot(a.xz[0] - b.xz[0], a.xz[1] - b.xz[1]);
        const walk = (a: Stop, b: Stop) =>
            nav?.plan(a.xz, b.xz, args.canPass)?.length ?? straight(a, b);
        const stops = siblings
            .map((p): Stop => ({ pin: p, xz: [p.world[0], p.world[2]] }))
            .sort((a, b) => straight(start, a) - straight(start, b))
            .slice(0, MAX_STOPS);
        const ordered = orderStops(start, stops, walk).flatMap(s => (s.pin ? [s.pin] : []));
        args.onRoute(ordered, `All ${category.label}`);
    };
    return { label: category.label, count: siblings.length, onRoute };
}
