import { useState } from 'react';
import { spoilerKey } from '@mabelguide/sdk';
import type { ChecklistRow as Row } from './checklist-rows.js';
import { UnseenRow } from './Spoilers.js';

/* SPOILERS-09: level 2's "?" rows, no name and no place, each with Reveal; a set of hundreds
 * says them as one count instead (ITEMS-44) */
function KeptCount({ label, count }: { label: string; count: number }) {
    if (count === 0) return null;
    return (
        <div className="collect-group is-unseen">
            <div className="sec-kicker">
                <span>{label}</span>
                <span>{count}</span>
            </div>
        </div>
    );
}

/* ITEMS-90: more rows than this are one line with a count until the player opens them */
const COLLAPSE_ABOVE = 8;

export function UnseenGroup({
    setId,
    rows,
    counted,
}: {
    setId: string;
    rows: readonly Row[];
    counted: boolean;
}) {
    const [open, setOpen] = useState(false);
    if (rows.length === 0) return null;
    if (counted) {
        /* a row not read isn't known to be missing: counted apart, never as not found (SPOILERS-22) */
        const missing = rows.filter(r => r.status === 'missing').length;
        return (
            <>
                <KeptCount label="Not found yet" count={missing} />
                <KeptCount label="Not tracked" count={rows.length - missing} />
            </>
        );
    }
    const collapsible = rows.length > COLLAPSE_ABOVE;
    /* closed to begin with each time the block is long again: down to eight (a reveal) and back */
    if (!collapsible && open) setOpen(false);
    const rowsId = `unseen-rows-${setId}`;
    const noun = `${rows.length} rows not found yet`;
    return (
        <div className="collect-group is-unseen">
            <div className="sec-kicker">
                <span>Not found yet</span>
                <span>{rows.length}</span>
                {collapsible && (
                    <button
                        type="button"
                        className="tool-btn"
                        aria-expanded={open}
                        aria-controls={rowsId}
                        aria-label={`${open ? 'Hide' : 'Show'} ${noun}`}
                        onClick={() => setOpen(!open)}
                    >
                        {open ? 'Hide' : 'Show'}
                    </button>
                )}
            </div>
            <div id={rowsId} className="collect-unseen-rows">
                {(!collapsible || open) &&
                    rows.map(r => (
                        <UnseenRow
                            key={r.entry.id}
                            className="collect-row"
                            revealKey={spoilerKey.row(setId, r.entry.id)}
                        />
                    ))}
            </div>
        </div>
    );
}
