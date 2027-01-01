import type { EnemyActor, GamePhase, GameState } from './types-schema.js';

/**
 * Whether a run has reached play after a state in `phase`, given whether it had before it
 * (`GamePhaseSchema`): `'in_stage'` reaches it, `'title'` ends it, and every other phase keeps
 * what was (a loading screen between stages or the pause menu after play; a boot screen, an
 * intro cutscene or the file select before it). The state is the player's own when this is true.
 */
export function playReachedAfter(before: boolean, phase: GamePhase): boolean {
    if (phase === 'in_stage') return true;
    if (phase === 'title') return false;
    return before;
}

/** An enemy that has a position: what a marker, a floor, a room covered or a distance reads. */
export type PlacedActor = EnemyActor & { x: number; y: number; z: number };

/** Whether a live enemy has its position (MAP-230): a boss may not, and is then never placed. */
export function isPlaced<T extends EnemyActor>(a: T): a is T & PlacedActor {
    return a.x !== undefined && a.y !== undefined && a.z !== undefined;
}

/** The highest number a co-op partner may have on the map: the local player is P1, partners P2 to P16. */
export const MAX_PLAYER_NUMBER = 16;

/**
 * An item listed both as held and as not read: the plugin contradicts itself, so the state is
 * refused (the sandbox's poll) rather than either list believed. `undefined` when there's none.
 */
export function findInventoryContradiction(state: GameState): string | undefined {
    if (!state.inventory || !state.inventoryUnread) return undefined;
    const held = new Set(state.inventory);
    const both = state.inventoryUnread.find(id => held.has(id));
    return both === undefined ? undefined : `inventoryUnread: "${both}" is also in inventory`;
}
