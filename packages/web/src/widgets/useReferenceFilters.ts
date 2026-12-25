import type { ActorFilter, GameState, ReferenceEntry, SpoilerView } from '@gameslate/sdk';
import {
    activeFilterWords,
    drawnFilters,
    heldChoices,
    passesFilters,
    pickChoice,
    type FilterPicks,
} from './actorFilters.js';
import { useSpoilers } from './Spoilers.js';

/* The chips over a catalogue Ref section's rows (QUEST-62, QUEST-63). */

/** what the player has set on one section's chips, kept a level up so closing the
 * section does not forget it */
export interface KeptFilters {
    picks: FilterPicks;
}
/** the kept filters of a section and how to change them */
export interface FilterMemory {
    kept: KeptFilters;
    keep: (next: KeptFilters) => void;
}
export const NO_FILTERS: KeptFilters = { picks: {} };

export interface ReferenceFilters<T> {
    filters: ActorFilter[];
    held: Record<string, string>;
    /** the rows that pass every choice held */
    rows: T[];
    /** what is on, for the line that says why nothing is left */
    activeWords: string[];
    pick: (filterId: string, choiceId: string | null) => void;
}

export function useReferenceFilters<T extends { entry: ReferenceEntry; view: SpoilerView }>(
    declared: readonly ActorFilter[] | undefined,
    listed: readonly T[],
    state: GameState | null,
    { kept, keep }: FilterMemory,
): ReferenceFilters<T> {
    const { scope } = useSpoilers();
    const { picks } = kept;
    /* a chip made only of hidden rows would tell they are there: drawn over shown rows alone */
    const filters = drawnFilters(
        declared ?? [],
        listed.filter(v => v.view === 'shown').map(v => v.entry),
    );
    const held = heldChoices(filters, picks, scope, state);
    /* a masked row's name is kept back, so no chip counts it; and while a choice is
     * held its "?" rows are left out, as the enemy list does, or the chip would count them */
    const narrowed = Object.keys(held).length > 0;
    const rows = listed.filter(
        v => passesFilters(v.entry, held) && !(narrowed && v.view === 'masked'),
    );
    return {
        filters,
        held,
        rows,
        activeWords: activeFilterWords(filters, held),
        pick: (id, choice) =>
            keep({ ...kept, picks: pickChoice({ filters, picks, held }, id, choice) }),
    };
}
