import type { ActorFilter, GameState } from '@gameslate/sdk';
import { offeredChoices } from './actorFilters.js';
import { useSpoilers } from './Spoilers.js';

/* A row of chips for each kind of filter, "All" first, and a search box over the names (QUEST-23). */

export function ActorFilterChips(props: {
    filters: readonly ActorFilter[];
    /** the choice each filter holds now */
    held: Readonly<Record<string, string>>;
    state: GameState | null;
    search: string;
    onPick: (filterId: string, choiceId: string | null) => void;
    onSearch: (text: string) => void;
    /** what the search box is for, said to a screen reader ("Search enemies") */
    searchLabel: string;
}) {
    const { scope } = useSpoilers();
    return (
        <div className="actor-filters">
            {props.filters.map(f => {
                const offered = offeredChoices(f, scope, props.state);
                /* a row with nothing to choose between is not drawn */
                if (offered.length === 0) return null;
                const held = props.held[f.id];
                return (
                    <div key={f.id} className="actor-filter-row" role="group" aria-label={f.label}>
                        <button
                            type="button"
                            className="actor-chip"
                            aria-pressed={held === undefined}
                            onClick={() => props.onPick(f.id, null)}
                        >
                            All
                        </button>
                        {offered.map(c => (
                            <button
                                key={c.id}
                                type="button"
                                className="actor-chip"
                                aria-pressed={held === c.id}
                                onClick={() => props.onPick(f.id, c.id)}
                            >
                                {c.label}
                            </button>
                        ))}
                    </div>
                );
            })}
            <input
                type="search"
                className="actor-search"
                aria-label={props.searchLabel}
                placeholder="Search"
                value={props.search}
                onChange={e => props.onSearch(e.target.value)}
            />
        </div>
    );
}
