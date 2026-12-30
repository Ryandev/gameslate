import {
    layerHidesCells,
    type EvaluationContext,
    type MapLandmark,
    type MapLayer,
} from '@mabelguide/sdk';
import { floorWithheld } from './floorSpoilers.js';
import { areaVisited, pinAreaUnvisited, type PinSpoilerContext } from './pinSpoilers.js';

/*
 * Whether a row's small piece of map is kept back (MISSIONS-61). It is cut from the whole Render
 * picture, which can't fog a room, so it is drawn only where the Map would hide nothing there. The
 * Map's own rules are asked, never written again.
 */
export function mapPieceKeptBack(
    pin: { lm: MapLandmark; layer: MapLayer; locationId: string },
    c: Pick<PinSpoilerContext, 'scope' | 'state' | 'pinRules'> & {
        ctx: EvaluationContext;
        /** the row is done: its place was reached, whatever this device saw */
        done: boolean;
    },
): boolean {
    const { scope, state, ctx } = c;
    /* MAP-581: a layer with `drawnWhen` hides cells at Everything too */
    if (layerHidesCells(pin.layer, scope.level)) return true;
    if (scope.level === 'all') return false;
    return (
        floorWithheld(pin.layer, scope.level, state, ctx) ||
        pinAreaUnvisited(pin.lm, c) ||
        (!c.done && !areaVisited(scope, pin.locationId))
    );
}
