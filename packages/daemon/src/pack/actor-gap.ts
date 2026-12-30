import type { GameState } from '@mabelguide/sdk';

/*
 * A pack that gives up on a torn actor-list read leaves `enemies`/`npcs` out for that poll: an
 * expected, one-poll state (Banjo-Kazooie, Super Mario 64 and DK64 do it by design). Sent as a
 * removal, every actor dot on connected screens would blink off for a poll. So within one location
 * a list that goes absent keeps the previous sample's list for one sample, and is removed only when
 * it is absent twice in a row (H4's pattern for discrete progress). An empty list is a real reading
 * and passes at once; a new location sends state:full and starts afresh (`held.clear()`).
 */

export const ACTOR_FIELDS = ['enemies', 'npcs'] as const;
export type ActorField = (typeof ACTOR_FIELDS)[number];

/** `next`, with a list that just went absent taken from `prev`; `held` records which, between calls. */
export function holdActorGap(prev: GameState, next: GameState, held: Set<ActorField>): GameState {
    const state = { ...next };
    for (const k of ACTOR_FIELDS) {
        if (next[k] === undefined && prev[k] !== undefined && !held.has(k)) {
            if (k === 'enemies') state.enemies = prev.enemies;
            else state.npcs = prev.npcs;
            held.add(k);
        } else {
            held.delete(k);
        }
    }
    return state;
}
