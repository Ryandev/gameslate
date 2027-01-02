import type { EvaluationContext, GameState, MapLandmark, MapLayer, PinRule } from '@mabelguide/sdk';
import { isLandmarkHidden } from '../ai/llm.js';
import type { LocationMap } from '../chat/nudge.js';
import { floorWithheld } from '../spoilers/floorSpoilers.js';
import { inLayer, pinSpoilerView } from '../spoilers/pinSpoilers.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/** What says whether the Map draws a pin now: the Map's own rules are asked, never written again. */
export interface DrawnPinContext {
    scope: SpoilerScope;
    state: GameState | null;
    pinRules: readonly PinRule[];
    ctx: EvaluationContext;
}

export interface FloorPin {
    lm: MapLandmark;
    layer: MapLayer;
}

/* The player's own ticks and the pack's pin categories are left out: they go by a pin's id and kind,
 * so they are the same for each pin of one id. */
function isDrawn({ lm, layer }: FloorPin, placeId: string, c: DrawnPinContext): boolean {
    if (isLandmarkHidden(lm, c.state, c.pinRules)) return false;
    if (floorWithheld(layer, c.scope.level, c.state, c.ctx)) return false;
    /* a ring waits for Next to name it (MAP-441); which of a step's rings it will be doesn't */
    const scope = lm.goal ? { ...c.scope, nextGoal: lm.goal } : c.scope;
    const at = {
        scope,
        state: c.state,
        pinRules: c.pinRules,
        manualDoneForGame: undefined,
        pinCategories: undefined,
    };
    return pinSpoilerView(lm, placeId, inLayer(at, layer)) !== 'withheld';
}

/**
 * ITEMS-105: the pin a step or row means by `pinId`, with its floor. A place may have several of one
 * id, each there under its own condition: the first the Map draws now, else the first of all.
 */
export function findDrawnPin(
    map: LocationMap,
    pin: { pinId: string; placeId: string },
    c: DrawnPinContext,
): FloorPin | undefined {
    const named = map.layers.flatMap(layer =>
        layer.landmarks.filter(lm => lm.id === pin.pinId).map(lm => ({ lm, layer })),
    );
    return named.find(found => isDrawn(found, pin.placeId, c)) ?? named[0];
}
