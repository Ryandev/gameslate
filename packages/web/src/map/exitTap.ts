import { effectiveLandmarkKind, type GameManifest, type MapLandmark } from '@mabelguide/sdk';

/*
 * Tapping an exit opens the map it leads to (MAP-518), and the exit there that leads back lights
 * for a moment (MAP-519). An exit names its place in `opensPlace`, or with none in its `area`.
 */

/** Where the player came from: the place just left. */
export interface CameFrom {
    placeId: string;
}

/** The place an exit leads to, or undefined for a pin that is not an exit or names none. */
export const exitPlaceOf = (lm: MapLandmark, from?: CameFrom): string | undefined => {
    if (effectiveLandmarkKind(lm) !== 'exit') return undefined;
    /* a way back leads where the player tapped in from (MAP-553): with no such tap it leads nowhere */
    return lm.backTo === 'came-from' ? from?.placeId : (lm.opensPlace ?? lm.area);
};

/** The place a tap on this exit goes straight to, or undefined where it opens its card: a pin the
 * level draws by name, to a place that may be opened and has a map (the gate of "Open map"). */
export function exitToOpen(
    lm: MapLandmark,
    gate: {
        /** the place the Map is showing: an exit of it that names it opens nothing */
        here: string;
        shown: boolean;
        openable: (placeId: string) => boolean;
        hasMap: (id: string) => boolean;
        /** the place the player tapped in from, if they did (MAP-553) */
        cameFrom?: CameFrom | undefined;
    },
): string | undefined {
    /* a way out that names a floor and no place leads to a floor of this place (MAP-639): its area is no place to open */
    /* a way out that names a floor and no place leads to a floor of this place (MAP-639): its area is no place to open */
    if (lm.opensFloor !== undefined && lm.opensPlace === undefined) return undefined;
    const place = exitPlaceOf(lm, gate.cameFrom);
    return place !== undefined &&
        place !== gate.here &&
        gate.shown &&
        gate.openable(place) &&
        gate.hasMap(place)
        ? place
        : undefined;
}

/** The floor of this place a tap on this exit goes straight to, or undefined where it opens its card
 * (MAP-639): it names a floor of the place shown, the level draws it by name, and the floor is not
 * the one shown and not held back. */
export function exitFloorToShow(
    lm: MapLandmark,
    gate: {
        /** the place the Map is showing */
        here: string;
        shown: boolean;
        shownFloor: string;
        floorOpenable: (floorId: string) => boolean;
    },
): string | undefined {
    const floor = lm.opensFloor;
    if (floor === undefined || effectiveLandmarkKind(lm) !== 'exit') return undefined;
    const ofThisPlace = lm.opensPlace === undefined || lm.opensPlace === gate.here;
    return ofThisPlace && gate.shown && floor !== gate.shownFloor && gate.floorOpenable(floor)
        ? floor
        : undefined;
}

/** The exits among these pins (the ones drawn on a floor of `here`) that name the floor just left
 * (MAP-640): a floor id means another floor where the exit opens another place. */
export const backFloorExitsOf = (
    pins: readonly MapLandmark[],
    left: { floorId: string; placeId: string },
): MapLandmark[] =>
    pins.filter(
        lm =>
            effectiveLandmarkKind(lm) === 'exit' &&
            lm.opensFloor === left.floorId &&
            (lm.opensPlace === undefined || lm.opensPlace === left.placeId),
    );

/** The place a tap on this exit pin goes straight to on this panel, or undefined (the card opens). */
export function exitTapped(
    p: {
        locationId: string;
        viewing?: { cameFrom?: CameFrom | undefined } | undefined;
        openPlace?: { hasMap: (id: string) => boolean } | undefined;
    },
    pins: {
        viewOf: (lm: MapLandmark) => string;
        placeMarks: { openable: (id: string) => boolean };
    },
    lm: MapLandmark,
): string | undefined {
    if (!p.openPlace) return undefined;
    return exitToOpen(lm, {
        here: p.locationId,
        shown: pins.viewOf(lm) === 'shown',
        openable: pins.placeMarks.openable,
        hasMap: p.openPlace.hasMap,
        cameFrom: p.viewing?.cameFrom,
    });
}

/**
 * The floor of `to` that holds the way back to where `exit` was tapped (MAP-574), or undefined: no way
 * back is named there. Where there are several, the lowest way in is taken for the lowest way back, and
 * so on up: each place has its own origin, but a higher door stays the higher one.
 */
export function floorOfWayBack(
    manifest: Pick<GameManifest, 'locations'> | null,
    { to, from, exit }: { to: string; from: CameFrom; exit: MapLandmark },
): string | undefined {
    const ways = (id: string) =>
        (manifest?.locations[id]?.map?.layers ?? [])
            .flatMap(l => l.landmarks.map(lm => ({ lm, floorId: l.id })))
            .sort((a, b) => a.lm.world[1] - b.lm.world[1]);
    const back = ways(to).filter(w => exitPlaceOf(w.lm, from) === from.placeId);
    const waysIn = ways(from.placeId).filter(w => exitPlaceOf(w.lm) === to);
    const nth = waysIn.findIndex(w => w.lm.id === exit.id);
    return back[Math.min(Math.max(nth, 0), back.length - 1)]?.floorId;
}

/** The exits among these pins (the ones drawn) that lead back to the place just left: every one,
 * for the places of a game have each their own origin, so which is nearest means nothing. */
export const backExitsOf = (pins: readonly MapLandmark[], from: CameFrom): MapLandmark[] =>
    pins.filter(lm => exitPlaceOf(lm, from) === from.placeId);
