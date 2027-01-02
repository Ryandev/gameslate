import {
    selectMapLayer,
    type EvaluationContext,
    type GameState,
    type MapLandmark,
    type MapLayer,
} from '@mabelguide/sdk';
import { isLandmarkHidden } from '../ai/llm.js';
import type { LocationMap } from '../chat/nudge.js';
import { floorsDrawn } from '../spoilers/floorSpoilers.js';
import { inLayer, pinDrawnView, type PinNameBase } from '../spoilers/pinSpoilers.js';

/** What says whether the Map draws a pin of a place now: what the Map itself asks with there. */
export interface DrawnPinContext extends PinNameBase {
    /** the state as the Map reads it with the pin's place in view (`stateAtPlace`) */
    state: GameState | null;
    ctx: EvaluationContext;
}

export interface FloorPin {
    lm: MapLandmark;
    layer: MapLayer;
    /** the pack says it isn't there now (MAP-381) */
    hidden: boolean;
}

/* The floors the Map lists, the one the player stands on among them (SPOILERS-36). */
function listedFloors(map: LocationMap, { scope, state, ctx }: DrawnPinContext): MapLayer[] {
    const at = state?.position;
    const standingOn = at ? [selectMapLayer(map, at, null, 0).layerId] : [];
    return floorsDrawn(map.layers, standingOn, { level: scope.level, state, ctx });
}

function isDrawn({ lm, layer }: FloorPin, placeId: string, c: DrawnPinContext): boolean {
    /* a ring waits for Next to name it (MAP-441); which of a step's rings it will be doesn't */
    const scope = lm.goal ? { ...c.scope, nextGoal: lm.goal } : c.scope;
    return pinDrawnView(lm, placeId, inLayer({ ...c, scope }, layer)) !== 'withheld';
}

/**
 * ITEMS-105: the pin a step or row means by `pinId`, with its floor. A place may have several of one
 * id, each there under its own condition: the first the Map draws now, else the first its pack
 * doesn't hide, else the first of all.
 */
export function findDrawnPin(
    map: LocationMap,
    pin: { pinId: string; placeId: string },
    c: DrawnPinContext,
): FloorPin | undefined {
    const named = map.layers.flatMap(layer =>
        layer.landmarks
            .filter(lm => lm.id === pin.pinId)
            .map(lm => ({ lm, layer, hidden: isLandmarkHidden(lm, c.state, c.pinRules) })),
    );
    if (named.length < 2) return named[0];
    const listed = listedFloors(map, c);
    return (
        named.find(found => listed.includes(found.layer) && isDrawn(found, pin.placeId, c)) ??
        named.find(found => !found.hidden) ??
        named[0]
    );
}
