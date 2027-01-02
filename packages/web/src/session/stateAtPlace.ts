import type { GameState } from '@mabelguide/sdk';

/** The state as the Map reads it with a place in view: the player's own as it is; for another,
 * nothing of theirs, not their marker nor what's around them (MAP-310). What points at a pin there
 * asks with the same one (ITEMS-105). */
export function stateAtPlace(state: GameState, placeId: string): GameState {
    if (placeId === state.locationId) return state;
    return { ...state, locationId: placeId, position: null, enemies: [], npcs: [] };
}
