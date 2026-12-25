import type { ActorFilter, GameState } from '@gameslate/sdk';
import { useEffect, useRef, type ReactNode } from 'react';
import { centredScroll, offeredChoices } from './actorFilters.js';
import { useSpoilers } from './Spoilers.js';

/* A row of chips for each kind of filter, "All" first, and a search box over the names (QUEST-23). */

/* On a phone the row is one line that scrolls (QUEST-64): the held chip is brought into view
 * whenever the choice held changes; where the row wraps there is nothing to scroll. */
function ChipRow(props: { label: string; held: string | undefined; children: ReactNode }) {
    const row = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const rowEl = row.current;
        const chip = rowEl?.querySelector<HTMLElement>('[aria-pressed="true"]');
        if (!rowEl || !chip) return;
        rowEl.scrollLeft = centredScroll({
            rowWidth: rowEl.clientWidth,
            chipLeft: chip.offsetLeft,
            chipWidth: chip.offsetWidth,
        });
    }, [props.held]);
    return (
        <div ref={row} className="actor-filter-row" role="group" aria-label={props.label}>
            {props.children}
        </div>
    );
}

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
                    <ChipRow key={f.id} label={f.label} held={held}>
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
                    </ChipRow>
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
