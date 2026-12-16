import { createContext, useContext, type ReactNode } from 'react';
import type { CollectibleStatus, ConditionResult } from '@gameslate/sdk';
import { EVERYTHING_SCOPE, type SpoilerScope } from '../spoiler-scope.js';

/*
 * The game's spoiler scope for the pages under it, and the two pieces every page draws an unseen
 * thing with: the "?" and its Reveal button (SPOILERS-13). The app always provides the scope
 * (App.tsx); without a provider a widget draws everything, as it did before levels, which is
 * what a widget's own test renders.
 */

export interface Spoilers {
    scope: SpoilerScope;
    /** draws one thing as level 3 would, remembered for this game (SPOILERS-13) */
    reveal: (key: string) => void;
}

const SpoilersContext = createContext<Spoilers>({ scope: EVERYTHING_SCOPE, reveal: () => {} });

export function SpoilersProvider(props: { value: Spoilers; children: ReactNode }) {
    return (
        <SpoilersContext.Provider value={props.value}>{props.children}</SpoilersContext.Provider>
    );
}

export function useSpoilers(): Spoilers {
    return useContext(SpoilersContext);
}

/** The "?" an unseen thing is drawn as: no name, no picture, no place. */
export function UnseenMark({ className = '' }: { className?: string }) {
    return (
        <span className={`unseen-mark ${className}`} role="img" aria-label="Not seen yet">
            ?
        </span>
    );
}

/** Under a "?": shows that one thing, accepting the spoiler (SPOILERS-13). */
export function RevealButton({ revealKey }: { revealKey: string }) {
    const { reveal } = useSpoilers();
    return (
        <button
            type="button"
            className="tool-btn reveal-btn"
            onClick={e => {
                /* the "?" may sit in a row that opens on a tap */
                e.stopPropagation();
                reveal(revealKey);
            }}
        >
            Reveal
        </button>
    );
}

/** A "?" row in a list (a quest, a step, a Ref entry, a checklist row), with its Reveal. */
export function UnseenRow({
    revealKey,
    className = '',
}: {
    revealKey: string;
    className?: string;
}) {
    return (
        <div className={`unseen-row ${className}`} data-unseen={revealKey}>
            <UnseenMark />
            <span className="unseen-row-label">Not seen yet</span>
            <RevealButton revealKey={revealKey} />
        </div>
    );
}

/** A collected/missing/not-tracked status as a spoiler fact's found state. */
export function foundOf(status: CollectibleStatus): ConditionResult {
    if (status === 'collected') return 'met';
    return status === 'missing' ? 'unmet' : 'unknown';
}
