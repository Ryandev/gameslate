import type {
    CollectibleEntry,
    CollectibleSet,
    CollectibleStatus,
    GameState,
    CounterView,
} from '@gameslate/sdk';
import { getCollectibleStatus } from '@gameslate/sdk';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { IconChat, IconClose, IconRoute } from '../icons.js';
import { checklistRowsShown } from './checklist-rows.js';
import { formatNeeds } from './common.js';
import { CollectDot, CollectPicture } from './CollectMark.js';
import { DoneMark, InlineUnknownCount, UnknownMark } from './GuideBits.js';

export interface ChecklistSheetProps {
    set: CollectibleSet;
    entries: CollectibleEntry[];
    state: GameState;
    /** display name for a location id (falls back to the entry's own name) */
    locationName: (entry: CollectibleEntry) => string;
    currentLocationName: string | undefined;
    /** returns a wayfind action when this entry has a pin on the current map */
    findWayfind: (entry: CollectibleEntry) => (() => void) | null;
    /** the set's own total, from the counter that totals it, when the state reads it (ITEMS-33) */
    total?: CounterView | null;
    /** Items' "Hide items not found yet": the not found are counted, not named (ITEMS-21) */
    hideNotFound: boolean;
    /** Items' "Hide items found": the found leave the list (ITEMS-22) */
    hideFound: boolean;
    onAsk: (entry: CollectibleEntry, needsText: string | null) => void;
    onClose: () => void;
    /** an entry's picture by icon id, when the player's assets have it */
    iconUrl: (iconId: string | undefined) => string | null;
    /** the items an entry takes, each shown held or not (Ref's needs line) */
    needItems: (ids: readonly string[]) => ReactNode;
}

interface Row {
    entry: CollectibleEntry;
    status: CollectibleStatus;
}

function groupRows(rows: Row[], name: (e: CollectibleEntry) => string, here: string | undefined) {
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
        const g = name(r.entry);
        groups.set(g, [...(groups.get(g) ?? []), r]);
    }
    return [...groups.entries()].sort(([a], [b]) => (a === here ? -1 : b === here ? 1 : 0));
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
    return (
        <>
            <dt className="collect-fact-lbl">{label}</dt>
            <dd className="collect-fact">{children}</dd>
        </>
    );
}

/*
 * What a row says once opened, each fact on its own labelled line and always in this order:
 * where it is, what it takes, what it gives (ITEMS-32, design rule 10). A fact the pack didn't
 * give is left out, and a row with none says nothing rather than a placeholder.
 */
function RowFacts({
    entry,
    needsText,
    props,
}: {
    entry: CollectibleEntry;
    needsText: string | null;
    props: ChecklistSheetProps;
}) {
    const needItems = entry.needItems ?? [];
    const hasNeeds = needsText !== null || needItems.length > 0;
    if (!entry.where && !hasNeeds && !entry.reward) return null;
    return (
        <dl className="collect-facts">
            {entry.where && <Fact label="Where">{entry.where}</Fact>}
            {hasNeeds && (
                <Fact label="Needs">
                    {needsText && <span className="collect-needs">{needsText}</span>}
                    {needItems.length > 0 && props.needItems(needItems)}
                </Fact>
            )}
            {entry.reward && <Fact label="Reward">{entry.reward}</Fact>}
        </dl>
    );
}

function ChecklistRowBody({
    entry,
    props,
}: {
    entry: CollectibleEntry;
    props: ChecklistSheetProps;
}) {
    const needs = formatNeeds(entry.needs);
    const wayfind = props.findWayfind(entry);
    return (
        <div className="collect-body">
            <RowFacts entry={entry} needsText={needs} props={props} />
            <div className="bomber-actions">
                {wayfind && (
                    <button type="button" className="tool-btn" onClick={wayfind}>
                        <IconRoute size={13} />
                        <span>Wayfind</span>
                    </button>
                )}
                <button
                    type="button"
                    className="tool-btn"
                    onClick={() => props.onAsk(entry, needs)}
                >
                    <IconChat />
                    <span>Ask in Chat</span>
                </button>
            </div>
        </div>
    );
}

const rowClass = (status: CollectibleStatus) =>
    status === 'collected' ? 'is-done' : status === 'missing' ? 'is-missing' : '';

/*
 * The row's mark on the left: the entry's own picture, else the set's picture (ITEMS-28,
 * ITEMS-29). In a list where some row has a picture, a row without one keeps the same square
 * frame, so the rows differ only by state; the dot only in a list with no pictures at all.
 */
function RowMarker({
    row,
    props,
    pictured,
}: {
    row: Row;
    props: ChecklistSheetProps;
    pictured: boolean;
}) {
    const pic = props.iconUrl(row.entry.icon) ?? props.iconUrl(props.set.icon);
    if (!pic && !pictured) return <CollectDot status={row.status} />;
    return <CollectPicture src={pic} status={row.status} />;
}

/* on the right, as Missions marks a done step: the tick once collected, the unknown mark while
 * not tracked, nothing while missing (ITEMS-29) */
function RowState({ status }: { status: CollectibleStatus }) {
    if (status === 'collected') return <DoneMark label="Collected" />;
    if (status === 'untracked') return <UnknownMark />;
    return null;
}

function ChecklistRow({
    row,
    props,
    pictured,
}: {
    row: Row;
    props: ChecklistSheetProps;
    pictured: boolean;
}) {
    const [open, setOpen] = useState(false);
    const { entry, status } = row;
    return (
        <div className={`collect-row ${rowClass(status)} ${open ? 'is-open' : ''}`}>
            <button
                type="button"
                className="collect-row-head"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                <RowMarker row={row} props={props} pictured={pictured} />
                <span className="collect-name">{entry.name}</span>
                <RowState status={status} />
            </button>
            {open && <ChecklistRowBody entry={entry} props={props} />}
        </div>
    );
}

/**
 * "collected/read" over the rows whose state is read, and the unread ones aside, as a slot grid
 * and a Missions section count (design rule 7): an unread row is neither collected nor missing,
 * so it isn't in the total. With none read, the unknown mark alone, as Missions draws it.
 */
function RowsCount({ rows, noun = '' }: { rows: readonly Row[]; noun?: string }) {
    const untracked = rows.filter(r => r.status === 'untracked').length;
    if (untracked === rows.length && rows.length > 0) return <UnknownMark size={14} />;
    const got = rows.filter(r => r.status === 'collected').length;
    return (
        <InlineUnknownCount
            count={`${got}/${rows.length - untracked}${noun}`}
            untracked={untracked}
        />
    );
}

function ChecklistHeader(p: {
    title: string;
    rows: readonly Row[];
    total: CounterView | null;
    onClose: () => void;
}) {
    return (
        <div className="modal-header">
            <div>
                <h2>{p.title}</h2>
                <div className="collect-sub">
                    {/* the counter knows more than the rows can say: a pair the save counts but
                     * can't tell apart is two unread rows and one collected (ITEMS-33) */}
                    {p.total ? (
                        <span>{`${p.total.text} collected`}</span>
                    ) : (
                        <RowsCount rows={p.rows} noun=" collected" />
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
}) {
    return (
        <div className="quickref-filter-bar">
            <span className="quickref-count-label">
                {p.showAll ? `All ${p.total}` : `${p.missing} still to find`}
            </span>
            <div className="depth-pills" role="tablist" aria-label="Filter">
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
        </div>
    );
}

/* over every entry, hidden ones too, so a filter never changes the rows' shape (ITEMS-29) */
const hasPictures = ({ set, entries, iconUrl }: ChecklistSheetProps) =>
    iconUrl(set.icon) !== null || entries.some(e => iconUrl(e.icon) !== null);

/** Checklist for any collectible set: grouped by area (current first), collected vs missing. */
export function ChecklistSheet(props: ChecklistSheetProps) {
    const [showAll, setShowAll] = useState(false);
    const rows: Row[] = props.entries.map(entry => ({
        entry,
        status: getCollectibleStatus(entry, props.state),
    }));
    const pictured = hasPictures(props);
    const { hideNotFound, hideFound } = props;
    const { shown, notFoundHidden } = checklistRowsShown(rows, {
        showAll,
        hideNotFound,
        hideFound,
    });
    /* over all the place's rows, hidden ones too: a count names nothing (ITEMS-21, ITEMS-22) */
    const placeCount = (place: string) => (
        <RowsCount rows={rows.filter(r => props.locationName(r.entry) === place)} />
    );
    /* an untracked row isn't known to be missing (fail-loud.md): it's counted aside in the header */
    const missing = rows.filter(r => r.status === 'missing').length;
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
                    onClose={props.onClose}
                />
                {/* with an Items option on, it decides what's listed (ITEMS-21, ITEMS-22) */}
                {!hideNotFound && !hideFound && (
                    <ChecklistFilterBar
                        showAll={showAll}
                        total={rows.length}
                        missing={missing}
                        onShowAll={setShowAll}
                    />
                )}
                <div className="collect-groups">
                    {shown.length === 0 && notFoundHidden === 0 && (
                        <p className="empty-note">Nothing left to find. Nice work!</p>
                    )}
                    {groupRows(shown, props.locationName, props.currentLocationName).map(
                        ([group, list]) => (
                            <div key={group} className="collect-group">
                                <div className="sec-kicker">
                                    <span>{group}</span>
                                    <span>
                                        {group === props.currentLocationName && 'You are here · '}
                                        {placeCount(group)}
                                    </span>
                                </div>
                                {list.map(r => (
                                    <ChecklistRow
                                        key={r.entry.id}
                                        row={r}
                                        props={props}
                                        pictured={pictured}
                                    />
                                ))}
                            </div>
                        ),
                    )}
                    {notFoundHidden > 0 && (
                        <p className="empty-note collect-hidden-note">
                            {notFoundHidden} more not found yet
                        </p>
                    )}
                </div>
            </section>
        </div>
    );
}
