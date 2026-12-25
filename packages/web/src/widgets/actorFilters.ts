import { evaluate, type ActorFacts, type ActorFilter, type GameState } from '@gameslate/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/* The chips above Ref's list of enemies (QUEST-23, QUEST-24): which are offered, which holds, which enemies pass. */

/** The player's own picks, by filter id; null is "All". A filter never touched has no entry. */
export type FilterPicks = Readonly<Record<string, string | null>>;

/**
 * The filters worth drawing: a kind that no entry of the loaded file has a value for (a list built
 * before the filter existed) is neither drawn nor held, so it cannot empty the list.
 */
export function drawnFilters(
    filters: readonly ActorFilter[],
    entries: readonly Pick<ActorFacts, 'filters'>[],
): ActorFilter[] {
    return filters.filter(f => entries.some(e => (e.filters?.[f.id]?.length ?? 0) > 0));
}

/** A filter's choices the player is offered: below "Everything", only those whose condition holds. */
export function offeredChoices(
    filter: ActorFilter,
    scope: Pick<SpoilerScope, 'level'>,
    state: GameState | null,
): ActorFilter['choices'] {
    if (scope.level === 'all') return filter.choices;
    return filter.choices.filter(
        c =>
            c.revealWhen === undefined ||
            (state !== null && evaluate(c.revealWhen, state) === 'met'),
    );
}

/**
 * The choice each filter holds now: the player's pick if it is still offered; else, for an area
 * that `startsOnHere` and was never touched, the choice naming the place the player is in.
 */
export function heldChoices(
    filters: readonly ActorFilter[],
    picks: FilterPicks,
    scope: Pick<SpoilerScope, 'level'>,
    state: GameState | null,
): Record<string, string> {
    const held: Record<string, string> = {};
    for (const f of filters) {
        const offered = offeredChoices(f, scope, state);
        const touched = Object.hasOwn(picks, f.id);
        const wanted = touched
            ? picks[f.id]
            : f.startsOnHere && state
              ? offered.find(c => c.locationId === state.locationId)?.id
              : undefined;
        if (wanted && offered.some(c => c.id === wanted)) held[f.id] = wanted;
    }
    return held;
}

/**
 * The picks after the player taps `choiceId` of `filterId`. A choice (not "All") lets go of a
 * place held only because its filter `startsOnHere` and was never tapped: that place was the
 * player's, not a choice they made, and with another filter on it would often empty the list.
 */
export function pickChoice(
    now: {
        filters: readonly ActorFilter[];
        picks: FilterPicks;
        held: Readonly<Record<string, string>>;
    },
    filterId: string,
    choiceId: string | null,
): FilterPicks {
    const letGo: Record<string, null> = {};
    if (choiceId !== null)
        for (const f of now.filters)
            if (f.id !== filterId && f.startsOnHere && !Object.hasOwn(now.picks, f.id))
                if (now.held[f.id] !== undefined) letGo[f.id] = null;
    return { ...now.picks, ...letGo, [filterId]: choiceId };
}

/** Where a chip row scrolls to so the chip sits in the middle of it (never before the start). */
export function centredScroll(at: {
    rowWidth: number;
    chipLeft: number;
    chipWidth: number;
}): number {
    return Math.max(0, at.chipLeft - (at.rowWidth - at.chipWidth) / 2);
}

/** Whether an enemy is in every choice held (kinds combine: all must hold). */
export function passesFilters(
    facts: Pick<ActorFacts, 'filters'>,
    held: Readonly<Record<string, string>>,
): boolean {
    return Object.entries(held).every(
        ([filterId, choice]) => facts.filters?.[filterId]?.includes(choice) === true,
    );
}

/** Whether a name holds the search words, as typed (case and edge spaces aside). */
export function nameMatches(name: string, search: string): boolean {
    const words = search.trim().toLowerCase();
    return words === '' || name.toLowerCase().includes(words);
}

/** What is on, for the line that says why nothing is left: `Boss`, `Area: Cave`, `"bat"`. */
export function activeFilterWords(
    filters: readonly ActorFilter[],
    held: Readonly<Record<string, string>>,
    search: string,
): string[] {
    const choices = filters.flatMap(f => {
        const label = f.choices.find(c => c.id === held[f.id])?.label;
        return label === undefined ? [] : [`${f.label}: ${label}`];
    });
    return search.trim() === '' ? choices : [...choices, `"${search.trim()}"`];
}
