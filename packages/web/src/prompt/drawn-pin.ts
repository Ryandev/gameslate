import {
    layerHidesCells,
    selectMapLayer,
    type EvaluationContext,
    type GameState,
    type MapLandmark,
    type SpoilerLevel,
} from '@mabelguide/sdk';
import type { LocationMap, PinOnMap } from '../chat/nudge.js';
import { findPinOnMap } from '../chat/nudge.js';
import { ownFloors } from '../session/sharedLayers.js';
import { floorsDrawn } from '../spoilers/floorSpoilers.js';

/** What decides whether the Map would draw a pin now. */
export interface DrawnPinRules {
    /** the pack hides the pin now (MAP-381) */
    isHidden: (lm: MapLandmark) => boolean;
    level: SpoilerLevel;
    state: GameState | null;
    ctx?: EvaluationContext;
    /** the map is the place the player is in: the floor they stand on stays listed (SPOILERS-36) */
    standsHere: boolean;
    /** a picture is cut from the floor, so a floor whose cells the Map hides is passed over (MAP-581) */
    passOverHidingFloors?: boolean;
}

/* the floor the Map puts the player on, which its floor list keeps; none with no position */
function standingFloorIds(map: LocationMap, rules: DrawnPinRules): string[] {
    const position = rules.standsHere ? (rules.state?.position ?? null) : null;
    if (position === null || map.layers.length === 0) return [];
    const own = { ...map, layers: ownFloors(map.layers) };
    return [selectMapLayer(own, position, null, 0).layerId];
}

/**
 * ITEMS-110: of the pins with this id, the first the Map would draw now (not hidden, its floor
 * in the Map's own floor list at the level); the one choice behind a step's button, floor and picture.
 */
export function drawnPinOnMap(
    map: LocationMap,
    pinId: string,
    rules: DrawnPinRules,
): PinOnMap | null {
    return drawnPinWhere(map, rules, lm => lm.id === pinId);
}

/** The first pin the Map would draw now that `matches` (ITEMS-110); the ring pin of a step asks it too. */
export function drawnPinWhere(
    map: LocationMap,
    rules: DrawnPinRules,
    matches: (lm: MapLandmark) => boolean,
): PinOnMap | null {
    const { level, state, ctx } = rules;
    const listed = floorsDrawn(map.layers, standingFloorIds(map, rules), { level, state, ctx });
    const listedIds = new Set(listed.map(floor => floor.id));
    return findPinOnMap(
        map,
        (lm, layer) =>
            matches(lm) &&
            !rules.isHidden(lm) &&
            listedIds.has(layer.id) &&
            !(rules.passOverHidingFloors === true && layerHidesCells(layer, level)),
    );
}
