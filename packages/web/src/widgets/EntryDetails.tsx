import type { EvaluationContext, GameState, ReferenceEntry } from '@gameslate/sdk';
import type { GuideContext } from '../prompt/guide-context.js';
import { IconNoteBadge, type IconNote } from '../icons.js';
import { FactLines } from './FactLines.js';
import { NeedItems } from './GuideBits.js';
import { rowRevealed } from '../pad/padSpoilers.js';
import { DroppedByText, useDroppedByEnv } from './DroppedByLine.js';
import { droppedByLine } from './droppedBy.js';
import { useSpoilers } from './Spoilers.js';

/* What a guide entry says once opened, wherever it opens: a Ref row, a Ref slot, an item's slot. */

type Note = IconNote;
const NOTES: Record<string, Note> = {
    a: 'A',
    up: 'up',
    down: 'down',
    left: 'left',
    right: 'right',
    forward: 'forward',
    back: 'back',
    'up-forward': 'up-forward',
    'down-forward': 'down-forward',
    'up-back': 'up-back',
    'down-back': 'down-back',
};

/** `song`: an ocarina song's notes, whose arrows are named as the C buttons (PADREF-96). */
export function Sequence({
    steps,
    label = 'sequence',
    song = false,
}: {
    steps: string[];
    label?: string;
    song?: boolean;
}) {
    return (
        <span className="mm-song-notes" aria-label={label}>
            {steps.map((s, i) => {
                const note = NOTES[s.toLowerCase()];
                return note ? (
                    <IconNoteBadge key={i} note={note} size={19} song={song} />
                ) : (
                    <span key={i}>{s}</span>
                );
            })}
        </span>
    );
}

interface EntryDetailsProps {
    entry: ReferenceEntry;
    state: GameState | null;
    ctx: EvaluationContext;
    guide: GuideContext;
}

/**
 * What a tap opens, in Ref and on an inventory slot: the labelled Where, Needs and Reward lines,
 * then what it's for and the rest of its notes (ITEMS-34, QUEST-07, design rule 10). A pack on
 * the older fields (a `where` sentence, `needs` items) is drawn by the same lines.
 */
export function EntryDetails({ entry, state, ctx, guide }: EntryDetailsProps) {
    const needs = entry.needs ?? [];
    /* a row held back (PADREF-34) stays out until its reveal is met: unknown does not reveal */
    const rows = (entry.rows ?? []).filter(r => rowRevealed(r, state, ctx));
    const { scope } = useSpoilers();
    const env = useDroppedByEnv();
    const dropped = droppedByLine({
        itemId: entry.item,
        sentence: entry.droppedBy,
        notes: env.notes,
        problem: env.problem,
        scope,
        state,
    });
    return (
        <>
            <FactLines
                where={entry.where}
                droppedBy={dropped && <DroppedByText line={dropped} show={env.show} />}
                needsText={entry.needsText}
                needItems={
                    needs.length > 0 && (
                        <NeedItems guide={guide} needs={needs} state={state} ctx={ctx} />
                    )
                }
                reward={entry.reward}
            />
            {entry.uses && (
                <ul className="entry-uses">
                    {entry.uses.map(u => (
                        <li key={u}>{u}</li>
                    ))}
                </ul>
            )}
            {entry.notes?.map(n => (
                <p key={n} className="mm-song-effect">
                    {n}
                </p>
            ))}
            {rows.length > 0 && (
                <div className="quickref-rows">
                    {rows.map(r => (
                        <div key={r.label} className="quickref-row-item">
                            <span className="quickref-row-lbl">{r.label}</span>
                            <p className="quickref-row-detail">{r.detail}</p>
                        </div>
                    ))}
                </div>
            )}
        </>
    );
}
