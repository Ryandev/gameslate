import { pinStandsOn, placePinMarked, type MapLandmark } from '@gameslate/sdk';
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

/** What the pins that open places mark: Next's step's place and the player's own place. */
export function placeMarksOf(scope: SpoilerScope): PlaceMarks {
    return {
        reached: id => placeReached(scope, id),
        next: (lm: MapLandmark) =>
            placePinMarked(lm, scope.nextGoal, id => placeReached(scope, id)),
        here: (lm: MapLandmark) => scope.here !== undefined && pinStandsOn(lm, scope.here),
    };
}
