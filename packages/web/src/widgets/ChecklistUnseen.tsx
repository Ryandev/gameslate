import { useState } from 'react';
import { spoilerKey } from '@gameslate/sdk';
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
                        onClick={() => setOpen(!open)}
                    >
                        {open ? 'Hide' : 'Show'}
                    </button>
                )}
            </div>
            {(!collapsible || open) &&
                rows.map(r => (
                    <UnseenRow
                        key={r.entry.id}
                        className="collect-row"
                        revealKey={spoilerKey.row(setId, r.entry.id)}
                    />
                ))}
        </div>
    );
}
