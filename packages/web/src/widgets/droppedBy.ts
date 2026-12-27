import type { ActorFacts, GameState } from '@gameslate/sdk';
import type { ActorNotes } from '../notes/actorNotes.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { actorMet } from './ActorFactsCard.js';
import { actorNameView } from './actorNameView.js';

/** How many enemies the line names before "and N more" (ITEMS-93). */
export const DROPPED_BY_NAMED = 4;

export type DroppedBy =
    | { kind: 'names'; names: Array<{ key: string; name: string }>; more: number }
    | { kind: 'sentence'; text: string };

/**
 * What an item's "Dropped by" line says (ITEMS-93, ITEMS-95): the enemies of the notes file whose
 * drops hold `itemId`, in the file's order, each name once, that the spoiler level lets be named
 * (the rule of the Ref list: met, or level 3); else the entry's own sentence; else nothing. A file
 * that isn't built or can't be read is the sentence, never "nothing drops it".
 */
export function droppedByLine(p: {
    itemId: string | undefined;
    sentence: string | undefined;
    notes: ActorNotes | null;
    problem: string | null;
    scope: SpoilerScope;
    state: GameState | null;
}): DroppedBy | null {
    const fallback =
        p.sentence === undefined ? null : { kind: 'sentence' as const, text: p.sentence };
    if (p.itemId === undefined || p.notes === null || p.problem !== null) return fallback;
    const seen = new Set<string>();
    const named: Array<{ key: string; name: string }> = [];
    for (const [key, facts] of Object.entries(p.notes)) {
        const name = facts.name;
        if (name === undefined || seen.has(name) || !dropsItem(facts, p.itemId)) continue;
        if (!mayName(p.scope, key, facts, p.state)) continue;
        seen.add(name);
        named.push({ key, name });
    }
    if (named.length === 0) return fallback;
    return {
        kind: 'names',
        names: named.slice(0, DROPPED_BY_NAMED),
        more: Math.max(0, named.length - DROPPED_BY_NAMED),
    };
}

const dropsItem = (facts: ActorFacts, itemId: string) =>
    facts.drops?.some(d => d.itemId === itemId) === true;

/* named at Everything; below it only an actor the game says was met (never an unknown record):
 * the Ref list's own rule (QUEST-10) asked, and made no looser by what it lets an unread one be */
function mayName(
    scope: SpoilerScope,
    key: string,
    facts: ActorFacts,
    state: GameState | null,
): boolean {
    if (actorNameView({ scope, key, facts, state, namesSafe: false }) !== 'shown') return false;
    return scope.level === 'all' || actorMet(facts, state) === 'met';
}
