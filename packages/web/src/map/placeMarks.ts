import {
    effectiveLandmarkKind,
    pinStandsOn,
    placePinMarked,
    type MapLandmark,
} from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { exitPlaceOf } from './exitTap.js';
import type { PlaceMarks } from './MapMarkers.js';

/**
 * Whether a place counts as reached for Next's mark (MAP-502): the player's own, one the device or
 * the save has them reached (SPOILERS-46), or any where the level draws Next's step: "Everything"
 * and "Where to go next" (the scope's `nextGoal` is null where the level holds the step back,
 * MAP-425, so nothing is marked then). "Only what I've found" marks reached places only.
 */
export const placeReached = (scope: SpoilerScope, placeId: string): boolean =>
    scope.level !== 'found' || scope.visited.has(placeId) || scope.here === placeId;

/**
 * Whether "Open map" is offered for a place (MAP-499): stricter than the mark, which "Where to go
 * next" draws on a place not yet reached. Below "Everything" only a place the player has reached, or
 * one on the way by exits to the place shown or to Next's (MAP-658).
 */
export const placeOpenable = (scope: SpoilerScope, placeId: string): boolean =>
    scope.level === 'all' ||
    scope.visited.has(placeId) ||
    scope.here === placeId ||
    (scope.onTheWay?.has(placeId) ?? false);

/** Whether this is a way out to the place beside `shownId` on `way`, towards its end (`1`) or its start
 * (`-1`). One that names only an `area` leads to the way's end alone, as the way itself does (MAP-658). */
function isStepOf(
    lm: MapLandmark,
    way: readonly string[] | undefined,
    { shownId, towards }: { shownId: string; towards: 1 | -1 },
): boolean {
    const at = way?.indexOf(shownId) ?? -1;
    const beside = at < 0 ? undefined : way?.[at + towards];
    if (beside === undefined || exitPlaceOf(lm) !== beside) return false;
    return lm.opensPlace !== undefined || towards === -1 || beside === way?.at(-1);
}

/** What the pins that open places mark on the map of `shownId`: Next's step's place and the player's
 * own place. Next's own way out leads to `shownId`: the ways out there only lead back from where Next
 * sent the player, so none is marked (MAP-573); a pin of the Whole map, no way out, still is. On a way by
 * exits, the exit towards Next and the one towards the player (MAP-659). */
export function placeMarksOf(scope: SpoilerScope, shownId: string): PlaceMarks {
    const wentThrough = scope.nextLeadsTo === shownId;
    return {
        reached: id => placeReached(scope, id),
        openable: id => placeOpenable(scope, id),
        next: (lm: MapLandmark) =>
            !(wentThrough && effectiveLandmarkKind(lm) === 'exit') &&
            (isStepOf(lm, scope.wayToNext, { shownId, towards: 1 }) ||
                placePinMarked(lm, scope.nextGoal, id => placeReached(scope, id))),
        here: (lm: MapLandmark) => scope.here !== undefined && pinStandsOn(lm, scope.here),
        back: (lm: MapLandmark) => isStepOf(lm, scope.wayBack, { shownId, towards: -1 }),
    };
}
