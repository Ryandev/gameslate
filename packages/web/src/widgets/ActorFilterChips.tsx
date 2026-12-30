import type { ActorFilter, GameState } from '@mabelguide/sdk';
import { useEffect, useRef, type ReactNode } from 'react';
import { centredScroll, offeredChoices } from './actorFilters.js';
import { useSpoilers } from './Spoilers.js';

/* One row of chips, "All" first and one held at a time (QUEST-23), buttons only: no search box. */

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
    /** the choice held now, by its filter's id; empty is "All" */
    held: Readonly<Record<string, string>>;
    state: GameState | null;
    onPick: (pick: { filterId: string; choiceId: string } | null) => void;
}) {
    const { scope } = useSpoilers();
    const offered = props.filters.flatMap(f =>
        offeredChoices(f, scope, props.state).map(c => ({ filterId: f.id, choice: c })),
    );
    /* a row with nothing to choose between is not drawn */
    if (offered.length === 0) return null;
    const [held] = Object.entries(props.held);
    return (
        <ChipRow label="Show" held={held?.join('/')}>
            <button
                type="button"
                className="actor-chip"
                aria-pressed={held === undefined}
                onClick={() => props.onPick(null)}
            >
                All
            </button>
            {offered.map(({ filterId, choice }) => (
                <button
                    key={`${filterId}/${choice.id}`}
                    type="button"
                    className="actor-chip"
                    aria-pressed={props.held[filterId] === choice.id}
                    onClick={() => props.onPick({ filterId, choiceId: choice.id })}
                >
                    {choice.label}
                </button>
            ))}
        </ChipRow>
    );
}
