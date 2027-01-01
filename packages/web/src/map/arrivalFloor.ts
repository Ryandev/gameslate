import {
    createEvaluationContext,
    type EvaluationContext,
    type GameState,
    type MapLayer,
    type SpoilerLevel,
} from '@mabelguide/sdk';
import type { MapPanelProps } from './map-types.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import { floorWithheld } from '../spoilers/floorSpoilers.js';

/**
 * The floor a place opens on when one is named on arrival (ITEMS-76, a way out's `opensFloor`,
 * MAP-639): not one the level holds back while another floor can be opened, where the place opens
 * on the floor it would choose itself. Only the arrival asks: a route's tag, "Show on map" and a
 * step's look at another floor still show a held-back floor, as SPOILERS-36 keeps them.
 */
export function arrivalFloor(
    layers: readonly Pick<MapLayer, 'id' | 'revealWhen'>[],
    named: string | undefined,
    view: { level: SpoilerLevel; state: GameState | null; ctx: EvaluationContext },
): string | undefined {
    const target = layers.find(l => l.id === named);
    if (target === undefined) return named;
    const held = (l: Pick<MapLayer, 'id' | 'revealWhen'>) =>
        floorWithheld(l, view.level, view.state, view.ctx);
    return held(target) && layers.some(l => l.id !== target.id && !held(l)) ? undefined : named;
}

/** The floor a place opens on when one is named on arrival: the one named, unless this screen's level
 * holds it back (`arrivalFloor`). */
export function useArrivalFloor(p: Pick<MapPanelProps, 'gameState' | 'catalogue' | 'mapConfig'>) {
    const { scope } = useSpoilers();
    const ctx = p.catalogue && p.gameState ? createEvaluationContext(p.catalogue, p.gameState) : {};
    return (named: string | undefined) =>
        arrivalFloor(p.mapConfig.layers, named, { level: scope.level, state: p.gameState, ctx });
}
