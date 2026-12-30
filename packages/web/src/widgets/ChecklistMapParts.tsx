import { mapCellMarks, type CollectibleEntry, type SpoilerLevel } from '@mabelguide/sdk';
import type { ReactNode } from 'react';
import { IconMap } from '../icons.js';
import type { ChecklistRow } from './checklist-rows.js';
import { InlineUnknownCount, UnknownMark } from './GuideBits.js';

/*
 * ITEMS-45: a list whose rows are places on the map (an entry's `mapCell`): a row opens the map
 * on its cell, and a place's heading says how many are left there and opens the map on them.
 */

/** What a row opens to say besides its actions (design rule 10): a mapped row with any keeps
 * opening them. */
export const hasFacts = (e: CollectibleEntry) =>
    e.where !== undefined ||
    e.reward !== undefined ||
    (e.needs?.length ?? 0) > 0 ||
    (e.needItems?.length ?? 0) > 0;

/** A row's map action: the map's own glyph, the words for screen readers (said once, on the
 * heading, for the eye). */
export function MapGo({ label }: { label?: string }) {
    return (
        <span className="collect-map-go" {...(label ? { 'aria-label': label } : {})}>
            <IconMap size={13} />
            {label ? null : 'Map'}
        </span>
    );
}

/**
 * A place's heading: "N left · Map", opening the map on the cells the map marks (MAP-29). A row
 * not read is counted aside with the unknown mark, never as found; all of them not read, the
 * mark alone. At level 1 a place with rows kept back says "More left", no number (ITEMS-44).
 * With nothing to show on the map, the plain heading.
 */
export function PlaceLeftHeading(p: {
    place: string;
    here: boolean;
    rows: readonly ChecklistRow[];
    level: SpoilerLevel;
    onShowCells: (cells: readonly string[]) => void;
    /** the list's own heading, for a place with nothing to show */
    plain: ReactNode;
}) {
    const marks = mapCellMarks(p.rows, p.level);
    const cells = marks.left.size > 0 ? [...marks.left] : [...marks.untracked];
    if (cells.length === 0) return <>{p.plain}</>;
    const allUnread = marks.left.size === 0 && marks.keptBack === 0;
    const count = marks.keptBack > 0 ? 'More left' : `${marks.left.size} left`;
    return (
        <button
            type="button"
            className="sec-kicker collect-place-go"
            onClick={() => p.onShowCells(cells)}
        >
            <span>{p.place}</span>
            <span>
                {p.here && 'You are here · '}
                {allUnread ? (
                    <UnknownMark size={14} />
                ) : (
                    <InlineUnknownCount count={count} untracked={marks.untracked.size} />
                )}
                {' · '}
                <MapGo />
            </span>
        </button>
    );
}
