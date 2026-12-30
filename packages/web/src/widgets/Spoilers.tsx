import { createContext, useContext, type ReactNode } from 'react';
import type { CollectibleStatus, ConditionResult, SpoilerView } from '@mabelguide/sdk';
import { UnknownMark } from './GuideBits.js';
import { EVERYTHING_SCOPE, type SpoilerScope } from '../spoilers/spoiler-scope.js';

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
export function RevealButton({
    revealKey,
    onRevealed,
}: {
    revealKey: string;
    /** after the reveal, for a card that redraws what it now shows */
    onRevealed?: () => void;
}) {
    const { reveal } = useSpoilers();
    return (
        <button
            type="button"
            className="tool-btn reveal-btn"
            onClick={e => {
                /* the "?" may sit in a row that opens on a tap */
                e.stopPropagation();
                reveal(revealKey);
                onRevealed?.();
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
    domKey = revealKey,
}: {
    revealKey: string;
    className?: string;
    /** what the page's markup says it is, when the reveal key would name the thing (QUEST-89) */
    domKey?: string;
}) {
    return (
        <div className={`unseen-row ${className}`} data-unseen={domKey}>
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

/**
 * SPOILERS-22: what a level keeps back unnamed, counted as a note under a list says it: the
 * things known not found or not reached, and apart from them those whose state isn't read,
 * which are never counted as not found (design rules 4 and 6, fail-loud.md).
 */
export function keptBack(
    rows: ReadonlyArray<{ view: SpoilerView; found: ConditionResult | 'none' }>,
): { notFound: number; unread: number } {
    const withheld = rows.filter(r => r.view === 'withheld');
    const unread = withheld.filter(r => r.found === 'unknown').length;
    return { notFound: withheld.length - unread, unread };
}

/** "3 more not reached yet · 2" and the unknown mark: the unread part said by the picture. */
export function KeptBackNote(props: {
    notFound: number;
    unread: number;
    /** the words for the ones known not found or reached */
    text: (count: number) => string;
    className: string;
}) {
    const { notFound, unread } = props;
    if (notFound === 0 && unread === 0) return null;
    return (
        <p className={props.className}>
            {notFound > 0 && props.text(notFound)}
            {unread > 0 && (
                <span className="kept-unread">
                    {`${notFound > 0 ? ' · ' : ''}${unread} `}
                    <UnknownMark size={14} />
                </span>
            )}
        </p>
    );
}
