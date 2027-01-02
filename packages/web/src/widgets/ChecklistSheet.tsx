import { spoilerKey } from '@mabelguide/sdk';
import type { CollectibleEntry, CollectibleSet, GameState, CounterView } from '@mabelguide/sdk';
import type { SpoilerLevel } from '@mabelguide/sdk';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { IconClose } from '../icons.js';
import { PlaceLeftHeading } from './ChecklistMapParts.js';
import {
    checklistRows,
    checklistRowsShown,
    groupRows,
    splitUnseen,
    type ChecklistRow as Row,
} from './checklist-rows.js';
import { ChecklistRow } from './ChecklistRow.js';
import { moveAlongButtons } from './groupArrows.js';
import type { GuideContext } from '../prompt/guide-context.js';
import { InlineUnknownCount, UnknownMark } from './GuideBits.js';
import { UnseenRow, useSpoilers } from './Spoilers.js';
import { UnseenGroup } from './ChecklistUnseen.js';

export interface ChecklistSheetProps {
    set: CollectibleSet;
    entries: CollectibleEntry[];
    state: GameState;
    /** display name for a location id (falls back to the entry's own name) */
    locationName: (entry: CollectibleEntry) => string;
    /** a row with no place stands apart, under no heading (ITEMS-101); absent: every row has one */
    hasPlace?: (entry: CollectibleEntry) => boolean;
    currentLocationName: string | undefined;
    /** returns a wayfind action when this entry has a pin on the current map */
    findWayfind: (entry: CollectibleEntry) => (() => void) | null;
    /** the set's own total, from the counter that totals it, when the state reads it (ITEMS-33) */
    total?: CounterView | null;
    /** Items' "Hide items found": the found leave the list (ITEMS-22) */
    hideFound: boolean;
    onAsk: (entry: CollectibleEntry, needsText: string | null) => void;
    onClose: () => void;
    /** an entry's picture by icon id, when the player's assets have it */
    iconUrl: (iconId: string | undefined) => string | null;
    /** the items an entry takes, each shown held or not (Ref's needs line) */
    needItems: (ids: readonly string[]) => ReactNode;
    /** opens the map on these cells, in a list whose rows are map cells (MAP-30, ITEMS-45) */
    onShowCells: (cells: readonly string[]) => void;
    /** where a row's `pinId` is on the map the player is on, and the route to it (ITEMS-48) */
    guide: GuideContext;
    /** a row's `opens`: replaces this list with that one (ITEMS-85); a row opens only a list
     * `canOpenList` says is loaded. Given by the ChecklistStack */
    onOpenList?: (setId: string) => void;
    canOpenList?: (setId: string) => boolean;
    /** goes back to the list this one was opened from; absent on the first list (ITEMS-87) */
    onBack?: () => void;
}

/**
 * "collected/read" over the rows whose state is read, and the unread ones aside, as a slot grid
 * and a Missions section count (design rule 7): an unread row is neither collected nor missing,
 * so it isn't in the total. With none read, the unknown mark alone, as Missions draws it.
 */
function RowsCount({
    rows,
    noun = '',
    foundOnly,
}: {
    rows: readonly Row[];
    noun?: string;
    /** SPOILERS-09: level 1 counts what's found, with no total */
    foundOnly: boolean;
}) {
    const untracked = rows.filter(r => r.status === 'untracked').length;
    if (untracked === rows.length && rows.length > 0) return <UnknownMark size={14} />;
    const got = rows.filter(r => r.status === 'collected').length;
    return (
        <InlineUnknownCount
            count={foundOnly ? `${got}${noun}` : `${got}/${rows.length - untracked}${noun}`}
            untracked={untracked}
        />
    );
}

function ChecklistHeader(p: {
    title: string;
    rows: readonly Row[];
    total: CounterView | null;
    foundOnly: boolean;
    onClose: () => void;
    onBack: (() => void) | undefined;
}) {
    return (
        <div className="modal-header">
            {p.onBack && (
                <button type="button" className="tool-btn" onClick={p.onBack}>
                    Back
                </button>
            )}
            <div>
                <h2>{p.title}</h2>
                <div className="collect-sub">
                    {/* the counter knows more than the rows can say: a pair the save counts but
                     * can't tell apart is two unread rows and one collected (ITEMS-33) */}
                    {p.total && !p.foundOnly ? (
                        <span>{`${p.total.text} collected`}</span>
                    ) : (
                        <RowsCount rows={p.rows} noun=" collected" foundOnly={p.foundOnly} />
                    )}
                </div>
            </div>
            <button
                type="button"
                className="tool-btn icon-only"
                aria-label="Close checklist"
                onClick={p.onClose}
            >
                <IconClose />
            </button>
        </div>
    );
}

function ChecklistFilterBar(p: {
    showAll: boolean;
    total: number;
    missing: number;
    onShowAll: (showAll: boolean) => void;
    /* a list of what's left has nothing for All to add: its count stays, its pills go (ITEMS-44) */
    pills: boolean;
}) {
    return (
        <div className="quickref-filter-bar">
            <span className="quickref-count-label">
                {p.showAll ? `All ${p.total}` : `${p.missing} still to find`}
            </span>
            {p.pills && (
                <div
                    className="depth-pills"
                    role="tablist"
                    aria-label="Filter"
                    onKeyDown={moveAlongButtons}
                >
                    <button
                        type="button"
                        className={`d-pill ${!p.showAll ? 'active' : ''}`}
                        onClick={() => p.onShowAll(false)}
                    >
                        Missing
                    </button>
                    <button
                        type="button"
                        className={`d-pill ${p.showAll ? 'active' : ''}`}
                        onClick={() => p.onShowAll(true)}
                    >
                        All
                    </button>
                </div>
            )}
        </div>
    );
}

/* over every entry, hidden ones too, so a filter never changes the rows' shape (ITEMS-29) */
const hasPictures = ({ set, entries, iconUrl }: ChecklistSheetProps) =>
    iconUrl(set.icon) !== null || entries.some(e => iconUrl(e.icon) !== null);

/* SPOILERS-09: a row is drawn, a "?" or kept back by the game's spoiler level */
function useRows(props: ChecklistSheetProps): Row[] {
    const { scope } = useSpoilers();
    return checklistRows({
        scope,
        setId: props.set.id,
        namesSafe: props.set.namesSafe,
        entries: props.entries,
        state: props.state,
        placeName: props.locationName,
    });
}

/** Checklist for any collectible set: grouped by area (current first), collected vs missing. */
/* a place's heading: in a list of map cells, what's left there and the map (ITEMS-45); else its
 * count, over all the place's rows, hidden ones too: a count names nothing (ITEMS-21, ITEMS-22) */
function PlaceHeading(p: {
    place: string;
    props: ChecklistSheetProps;
    rows: readonly Row[];
    mapped: boolean;
    level: SpoilerLevel;
}) {
    const here = p.place === p.props.currentLocationName;
    const rows = p.rows.filter(r => p.props.locationName(r.entry) === p.place);
    const plain = (
        <div className="sec-kicker">
            <span>{p.place}</span>
            <span>
                {here && 'You are here · '}
                <RowsCount rows={rows} foundOnly={p.level === 'found'} />
            </span>
        </div>
    );
    if (!p.mapped) return plain;
    return (
        <PlaceLeftHeading
            place={p.place}
            here={here}
            rows={rows}
            level={p.level}
            onShowCells={p.props.onShowCells}
            plain={plain}
        />
    );
}

/* a place's rows: the named ones, and the "?" rows its place can say (ITEMS-82, SPOILERS-51) */
function PlaceRows(p: { list: readonly Row[]; props: ChecklistSheetProps; pictured: boolean }) {
    return p.list.map(r =>
        r.view === 'shown' ? (
            <ChecklistRow key={r.entry.id} row={r} props={p.props} pictured={p.pictured} />
        ) : (
            <UnseenRow
                key={r.entry.id}
                className="collect-row"
                revealKey={spoilerKey.row(p.props.set.id, r.entry.id)}
            />
        ),
    );
}

export function ChecklistSheet(props: ChecklistSheetProps) {
    const [showAll, setShowAll] = useState(false);
    const { scope } = useSpoilers();
    const rows = useRows(props);
    const pictured = hasPictures(props);
    const { hideFound } = props;
    const foundOnly = scope.level === 'found';
    const leftOnly = props.set.rows === 'left';
    /* a list whose rows are places on the map: its rows and headings open the map (ITEMS-45) */
    const mapped = props.entries.some(e => e.mapCell !== undefined);
    const { shown, unseen, notFoundHidden } = checklistRowsShown(rows, {
        showAll,
        level: scope.level,
        hideFound,
        leftOnly,
    });
    /* a "?" row in a place the level names goes under it; the rest stay at the bottom (ITEMS-82) */
    const { placed, rest } = splitUnseen(unseen, leftOnly);
    /* an untracked row isn't known to be missing (fail-loud.md): it's counted aside in the header */
    const missing = rows.filter(r => r.status === 'missing').length;
    const { groups, placeless } = groupRows(
        [...shown, ...placed],
        props.locationName,
        props.currentLocationName,
        props.hasPlace ?? (() => true),
    );
    return (
        <div className="settings-backdrop" onClick={props.onClose}>
            <section
                className="settings-modal collect-sheet"
                role="dialog"
                aria-label={`${props.set.noun} checklist`}
                onClick={e => e.stopPropagation()}
            >
                <ChecklistHeader
                    title={props.set.title}
                    rows={rows}
                    total={props.total ?? null}
                    foundOnly={foundOnly}
                    onClose={props.onClose}
                    onBack={props.onBack}
                />
                {/* below level 3, or with an Items option on, they decide (SPOILERS-09, ITEMS-22) */}
                {scope.level === 'all' && !hideFound && (
                    <ChecklistFilterBar
                        pills={!leftOnly}
                        showAll={showAll}
                        total={rows.length}
                        missing={missing}
                        onShowAll={setShowAll}
                    />
                )}
                <div className="collect-groups">
                    {shown.length === 0 && unseen.length === 0 && notFoundHidden === 0 && (
                        <p className="empty-note">Nothing left to find. Nice work!</p>
                    )}
                    {groups.map(([group, list]) => (
                        <div key={group} className="collect-group">
                            <PlaceHeading
                                place={group}
                                props={props}
                                rows={rows}
                                mapped={mapped}
                                level={scope.level}
                            />
                            <PlaceRows list={list} props={props} pictured={pictured} />
                        </div>
                    ))}
                    {placeless.length > 0 && (
                        <div className="collect-group">
                            <PlaceRows list={placeless} props={props} pictured={pictured} />
                        </div>
                    )}
                    <UnseenGroup setId={props.set.id} rows={rest} counted={leftOnly} />
                    {notFoundHidden > 0 && (
                        <p className="empty-note collect-hidden-note">More not found yet</p>
                    )}
                </div>
            </section>
        </div>
    );
}
