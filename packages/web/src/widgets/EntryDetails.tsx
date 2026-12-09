import type { EvaluationContext, GameState, ReferenceEntry } from '@gameslate/sdk';
import type { GuideContext } from '../guide-context.js';
import { IconNoteBadge } from '../icons.js';
import { NeedsLine } from './GuideBits.js';

/* What a guide entry says once opened, wherever it opens: a Ref row, a Ref slot, an item's slot. */

type Note = 'A' | 'up' | 'down' | 'left' | 'right';
const NOTES: Record<string, Note> = {
    a: 'A',
    up: 'up',
    down: 'down',
    left: 'left',
    right: 'right',
};

export function Sequence({ steps }: { steps: string[] }) {
    return (
        <div className="mm-song-notes" aria-label="sequence">
            {steps.map((s, i) => {
                const note = NOTES[s.toLowerCase()];
                return note ? (
                    <IconNoteBadge key={i} note={note} size={19} />
                ) : (
                    <span key={i}>{s}</span>
                );
            })}
        </div>
    );
}

interface EntryDetailsProps {
    entry: ReferenceEntry;
    state: GameState | null;
    ctx: EvaluationContext;
    guide: GuideContext;
}

/** An entry's notes, rows and needs: what a tap opens, in Ref and on an inventory slot. */
export function EntryDetails({ entry, state, ctx, guide }: EntryDetailsProps) {
    return (
        <>
            {entry.where && <p className="entry-where">{entry.where}</p>}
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
            {entry.rows && (
                <div className="quickref-rows">
                    {entry.rows.map(r => (
                        <div key={r.label} className="quickref-row-item">
                            <span className="quickref-row-lbl">{r.label}</span>
                            <p className="quickref-row-detail">{r.detail}</p>
                        </div>
                    ))}
                </div>
            )}
            {entry.needs && <NeedsLine guide={guide} needs={entry.needs} state={state} ctx={ctx} />}
        </>
    );
}
