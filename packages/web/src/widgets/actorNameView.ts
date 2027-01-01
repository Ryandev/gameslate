import {
    actorNamed,
    spoilerKey,
    type ActorFacts,
    type GameState,
    type SpoilerView,
} from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/*
 * Whether an enemy's name may be drawn at the player's spoiler level (QUEST-09, QUEST-14): named
 * once the game records it was met or the story has come to it (QUEST-103); with no record, a record that isn't read, or before the game's
 * state arrives, only at level 3. The Ref list of enemies asks here (the Map's boss bar takes the pack's label, MAP-122).
 */
export function actorNameView({
    scope,
    key,
    facts,
    state,
    namesSafe,
}: {
    scope: SpoilerScope;
    key: string;
    facts: ActorFacts;
    state: GameState | null;
    namesSafe: boolean;
}): SpoilerView {
    const named = actorNamed(facts, state);
    return scope.view(
        spoilerKey.actor(key),
        {
            found: named,
            /* the pack says the names are no spoiler (QUEST-14): named at every level */
            ...(namesSafe ? { safe: 'met' as const } : {}),
            /* no record of meeting it, or its record isn't read (the title screen, a load): nothing
               says it's been seen, so it waits for level 3 rather than being named on an unknown
               (QUEST-10, #1065); the list's names go while a load lasts, none are kept */
            ...(!namesSafe && named === 'unknown' ? { safe: 'unknown' as const } : {}),
            kind: 'find',
        },
        [facts.name ?? ''],
    );
}
