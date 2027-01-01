import {
    choicePlaces,
    evaluate,
    type ActorFacts,
    type ActorFilter,
    type ActorFilterChoice,
    type GameState,
} from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/* The chips above Ref's list of enemies (QUEST-23, QUEST-24): which are offered, which holds, which enemies pass. */

/**
 * The player's own picks, by filter id; null once another chip or "All" is
 * tapped. Empty until the first tap.
 */
export type FilterPicks = Readonly<Record<string, string | null>>;

/**
 * The filters worth drawing: a kind that no entry of the loaded file has a value for (a list built
 * before the filter existed) is neither drawn nor held, so it cannot empty the list.
 */
export function drawnFilters(
    filters: readonly ActorFilter[],
    entries: readonly Pick<ActorFacts, 'filters'>[],
): ActorFilter[] {
    const drawn = filters.filter(f => entries.some(e => (e.filters?.[f.id]?.length ?? 0) > 0));
    return [...drawn.filter(isPlaces), ...drawn.filter(f => !isPlaces(f))];
}

/**
 * The filters without the choices whose every entry is absent until it may be named (QUEST-108): such a
 * chip would tell of it, tapped or held by where the player stands. One nobody in the file has stays.
 */
export function withoutAbsentChoices(
    filters: readonly ActorFilter[],
    { inFile, present }: Record<'inFile' | 'present', readonly Pick<ActorFacts, 'filters'>[]>,
): ActorFilter[] {
    return filters.map(f => {
        const has = (c: ActorFilterChoice) => (e: Pick<ActorFacts, 'filters'>) =>
            e.filters?.[f.id]?.includes(c.id) === true;
        return {
            ...f,
            choices: f.choices.filter(c => present.some(has(c)) || !inFile.some(has(c))),
        };
    });
}

/** Places come before the other kinds in the one row: All, the places, Bosses (QUEST-23). */
const isPlaces = (f: ActorFilter): boolean =>
    f.startsOnHere === true || f.choices.some(c => choicePlaces(c).length > 0);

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
 * The one choice held now, by its filter's id, or none for "All" (QUEST-23): the player's pick if
 * it is still offered; else, while no chip was ever tapped, the place a `startsOnHere` filter
 * names for where the player is.
 */
export function heldChoices(
    filters: readonly ActorFilter[],
    picks: FilterPicks,
    scope: Pick<SpoilerScope, 'level'>,
    state: GameState | null,
): Record<string, string> {
    const untouched = Object.keys(picks).length === 0;
    for (const f of filters) {
        const wanted = offeredChoices(f, scope, state).find(c =>
            untouched
                ? f.startsOnHere && state !== null && choicePlaces(c).includes(state.locationId)
                : c.id === picks[f.id],
        );
        if (wanted) return { [f.id]: wanted.id };
    }
    return {};
}

/**
 * "All" held on purpose, for a list that doesn't know its filters yet (an ask landing before the
 * enemies load, ITEMS-97): not empty, so `heldChoices` doesn't read it as never tapped, and it names
 * no filter, so no chip is held. The next tap replaces it (`pickChoice`).
 */
export const ALL_PICKED: FilterPicks = { '': null };

/** The picks after a tap: that choice alone, or none at all for "All" (QUEST-23, QUEST-65). */
export function pickChoice(
    filters: readonly ActorFilter[],
    pick: { filterId: string; choiceId: string } | null,
): FilterPicks {
    return Object.fromEntries(
        filters.map(f => [f.id, f.id === pick?.filterId ? pick.choiceId : null]),
    );
}

/** Where a chip row scrolls to so the chip sits in the middle of it (never before the start). */
export function centredScroll(at: {
    rowWidth: number;
    chipLeft: number;
    chipWidth: number;
}): number {
    return Math.max(0, at.chipLeft - (at.rowWidth - at.chipWidth) / 2);
}

/** Whether an enemy is in every choice held (one at most: QUEST-23). */
export function passesFilters(
    facts: Pick<ActorFacts, 'filters'>,
    held: Readonly<Record<string, string>>,
): boolean {
    return Object.entries(held).every(
        ([filterId, choice]) => facts.filters?.[filterId]?.includes(choice) === true,
    );
}

/**
 * The line for a chip whose enemies are all held back: none are met yet, or where none can be met
 * (QUEST-105) they are still to come. It names none and gives no count (the page gives the count).
 * A place says "in <place>"; a kind says its own word.
 */
export function heldBackWords(
    filters: readonly ActorFilter[],
    held: Readonly<Record<string, string>>,
    canBeMet: boolean,
): string {
    const choice = filters.flatMap(f => f.choices.filter(c => c.id === held[f.id]))[0];
    const isPlace = choice !== undefined && choicePlaces(choice).length > 0;
    if (!canBeMet)
        return `${isPlace ? `Enemies in ${choice.label}` : (choice?.label ?? 'Enemies')}: still to come.`;
    if (choice === undefined) return 'No enemies met yet.';
    if (isPlace) return `No enemies in ${choice.label} met yet.`;
    return `No ${choice.label.toLowerCase()} met yet.`;
}

/** What is on, for the line that says why nothing is left: `Kind: Boss`, `Area: Cave`. */
export function activeFilterWords(
    filters: readonly ActorFilter[],
    held: Readonly<Record<string, string>>,
): string[] {
    return filters.flatMap(f => {
        const label = f.choices.find(c => c.id === held[f.id])?.label;
        return label === undefined ? [] : [`${f.label}: ${label}`];
    });
}
