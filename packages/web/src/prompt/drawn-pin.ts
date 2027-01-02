import type { EvaluationContext, GameState, MapLandmark, SpoilerLevel } from '@mabelguide/sdk';
import type { LocationMap, PinOnMap } from '../chat/nudge.js';
import { findPinOnMap } from '../chat/nudge.js';
import { floorWithheld } from '../spoilers/floorSpoilers.js';

/** What decides whether the Map would draw a pin now. */
export interface DrawnPinRules {
    /** the pack hides the pin now (MAP-381) */
    isHidden: (lm: MapLandmark) => boolean;
    level: SpoilerLevel;
    state: GameState | null;
    ctx?: EvaluationContext;
}

/**
 * ITEMS-110: of the pins with this id, the first the Map would draw now (not hidden, its floor
 * in the list at the level); the one choice behind a step's button, floor and picture.
 */
export function drawnPinOnMap(
    map: LocationMap,
    pinId: string,
    rules: DrawnPinRules,
): PinOnMap | null {
    return findPinOnMap(
        map,
        (lm, layer) =>
            lm.id === pinId &&
            !rules.isHidden(lm) &&
            !floorWithheld(layer, rules.level, rules.state, rules.ctx),
    );
}
