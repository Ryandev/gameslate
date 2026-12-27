import { createContext, useContext, type ReactNode } from 'react';
import type { ActorNotes } from '../notes/actorNotes.js';
import type { DroppedBy } from './droppedBy.js';

/*
 * What an item's "Dropped by" line needs of the app (ITEMS-93 to ITEMS-95): the enemy notes built on
 * the player's PC (or why they can't be read), and how a name opens that enemy's entry in Ref. The
 * app provides it (PageContexts.tsx); without one a card has no notes, so the line is the entry's
 * sentence, as a widget's own test renders it.
 */
export interface DroppedByEnv {
    notes: ActorNotes | null;
    /** why a notes file that is there can't be used; null when it can, or isn't built */
    problem: string | null;
    /** opens that enemy's entry in the pack's enemy list; null where nothing can open it */
    show: ((actorKey: string) => void) | null;
}

const NONE: DroppedByEnv = { notes: null, problem: null, show: null };
const DroppedByContext = createContext<DroppedByEnv>(NONE);

export function DroppedByProvider(props: { value: DroppedByEnv; children: ReactNode }) {
    return (
        <DroppedByContext.Provider value={props.value}>{props.children}</DroppedByContext.Provider>
    );
}

export const useDroppedByEnv = (): DroppedByEnv => useContext(DroppedByContext);

/** The line's words: the names, each opening its enemy, "+N more"; or the pack's sentence. Names
 * are the game's own text, drawn as text in their own slots. */
export function DroppedByText({ line, show }: { line: DroppedBy; show: DroppedByEnv['show'] }) {
    if (line.kind === 'sentence') return line.text;
    return (
        <>
            {line.names.map(n =>
                show ? (
                    <button
                        key={n.key}
                        type="button"
                        className="guide-need drop-chip"
                        onClick={() => show(n.key)}
                    >
                        {n.name}
                    </button>
                ) : (
                    <span key={n.key} className="guide-need">
                        {n.name}
                    </span>
                ),
            )}
            {line.more > 0 && <span className="drop-more">{`+${line.more} more`}</span>}
        </>
    );
}
