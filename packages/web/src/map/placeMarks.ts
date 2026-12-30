import {
    effectiveLandmarkKind,
    pinStandsOn,
    placePinMarked,
    type MapLandmark,
} from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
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
 * next" draws on a place not yet reached. Below "Everything" only a place the player has reached.
 */
export const placeOpenable = (scope: SpoilerScope, placeId: string): boolean =>
    scope.level === 'all' || scope.visited.has(placeId) || scope.here === placeId;

/** What the pins that open places mark on the map of `shownId`: Next's step's place and the player's
 * own place. Next's own way out leads to `shownId`: the ways out there only lead back from where Next
 * sent the player, so none is marked (MAP-573); a pin of the Whole map, no way out, still is. */
export function placeMarksOf(scope: SpoilerScope, shownId: string): PlaceMarks {
    const wentThrough = scope.nextLeadsTo === shownId;
    return {
        reached: id => placeReached(scope, id),
        openable: id => placeOpenable(scope, id),
        next: (lm: MapLandmark) =>
            !(wentThrough && effectiveLandmarkKind(lm) === 'exit') &&
            placePinMarked(lm, scope.nextGoal, id => placeReached(scope, id)),
        here: (lm: MapLandmark) => scope.here !== undefined && pinStandsOn(lm, scope.here),
    };
}
