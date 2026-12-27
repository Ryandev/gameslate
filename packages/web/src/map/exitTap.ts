import { effectiveLandmarkKind, type MapLandmark, type MapLayer } from '@gameslate/sdk';

/*
 * Tapping an exit opens the map it leads to (MAP-512), and the exit there that leads back lights
 * for a moment (MAP-513). An exit names its place in `opensPlace`, or with none in its `area`.
 */

/** Where the player came from: the place just left, and where the tapped exit stood in it. */
export interface CameFrom {
    placeId: string;
    world: readonly [number, number, number];
}

/** The place an exit leads to, or undefined for a pin that is not an exit or names none. */
export const exitPlaceOf = (lm: MapLandmark): string | undefined =>
    effectiveLandmarkKind(lm) === 'exit' ? (lm.opensPlace ?? lm.area) : undefined;

/** The place a tap on this exit goes straight to, or undefined where it opens its card: a pin the
 * level draws by name, to a place that may be opened and has a map (the gate of "Open map"). */
export function exitToOpen(
    lm: MapLandmark,
    gate: {
        shown: boolean;
        openable: (placeId: string) => boolean;
        hasMap: (id: string) => boolean;
    },
): string | undefined {
    const place = exitPlaceOf(lm);
    return place !== undefined && gate.shown && gate.openable(place) && gate.hasMap(place)
        ? place
        : undefined;
}

/** The place a tap on this exit pin goes straight to on this panel, or undefined (the card opens). */
export function exitTapped(
    p: { openPlace?: { hasMap: (id: string) => boolean } | undefined },
    pins: {
        viewOf: (lm: MapLandmark) => string;
        placeMarks: { openable: (id: string) => boolean };
    },
    lm: MapLandmark,
): string | undefined {
    if (!p.openPlace) return undefined;
    return exitToOpen(lm, {
        shown: pins.viewOf(lm) === 'shown',
        openable: pins.placeMarks.openable,
        hasMap: p.openPlace.hasMap,
    });
}

const distance = (a: readonly number[], b: readonly number[]) =>
    Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/** The exit of these floors that leads back to the place just left: the nearest to where the
 * tapped exit stood when several, none when none. */
export function backExitOf(layers: readonly MapLayer[], from: CameFrom): MapLandmark | undefined {
    let best: MapLandmark | undefined;
    for (const lm of layers.flatMap(l => l.landmarks)) {
        if (exitPlaceOf(lm) !== from.placeId) continue;
        if (!best || distance(lm.world, from.world) < distance(best.world, from.world)) best = lm;
    }
    return best;
}
