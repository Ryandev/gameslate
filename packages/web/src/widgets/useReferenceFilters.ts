import type { ActorFilter, GameState, ReferenceEntry, SpoilerView } from '@gameslate/sdk';
import { useState } from 'react';
import {
    activeFilterWords,
    drawnFilters,
    heldChoices,
    nameMatches,
    passesFilters,
    type FilterPicks,
} from './actorFilters.js';
import { useSpoilers } from './Spoilers.js';

/* The chips and search over a catalogue Ref section's rows (QUEST-62, QUEST-63). */

export interface ReferenceFilters<T> {
    filters: ActorFilter[];
    held: Record<string, string>;
    search: string;
    /** the rows that pass every choice held and the search */
    rows: T[];
    /** what is on, for the line that says why nothing is left */
    activeWords: string[];
    pick: (filterId: string, choiceId: string | null) => void;
    setSearch: (text: string) => void;
}

export function useReferenceFilters<T extends { entry: ReferenceEntry; view: SpoilerView }>(
    declared: readonly ActorFilter[] | undefined,
    listed: readonly T[],
    state: GameState | null,
): ReferenceFilters<T> {
    const { scope } = useSpoilers();
    /* kept while the page is open, as the enemy list's are */
    const [picks, setPicks] = useState<FilterPicks>({});
    const [search, setSearch] = useState('');
    const filters = drawnFilters(
        declared ?? [],
        listed.map(v => v.entry),
    );
    const held = heldChoices(filters, picks, scope, state);
    /* a masked row's name is kept back, so a search never matches it */
    const rows = listed.filter(
        v =>
            passesFilters(v.entry, held) &&
            (search.trim() === '' || (v.view !== 'masked' && nameMatches(v.entry.title, search))),
    );
    return {
        filters,
        held,
        search,
        rows,
        activeWords: activeFilterWords(filters, held, search),
        pick: (id, choice) => setPicks({ ...picks, [id]: choice }),
        setSearch,
    };
}
