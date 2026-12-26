import type {
    CollectibleEntry,
    CollectibleSet,
    CollectibleStatus,
    GameState,
    CounterView,
    MapLandmark,
} from '@gameslate/sdk';
import type { SpoilerLevel } from '@gameslate/sdk';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { IconChat, IconClose, IconMap, IconRoute } from '../icons.js';
import { hasFacts, MapGo, PlaceLeftHeading } from './ChecklistMapParts.js';
import { checklistRows, checklistRowsShown, type ChecklistRow as Row } from './checklist-rows.js';
import { formatNeeds } from './common.js';
import { CollectDot, CollectPicture } from './CollectMark.js';
import { FactLines } from './FactLines.js';
import type { GuideContext } from '../prompt/guide-context.js';
import { DoneMark, InlineUnknownCount, PinAction, UnknownMark } from './GuideBits.js';
import { useSpoilers } from './Spoilers.js';
import { UnseenGroup } from './ChecklistUnseen.js';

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
}

/* ITEMS-48: the pin a row names, when it is on the map the player is on */
const pinOf = (entry: CollectibleEntry, props: ChecklistSheetProps) =>
    entry.pinId ? props.guide.pinHere(entry.pinId, entry.locationId) : null;

/* the sheet shuts over the map, as a wayfind does */
const routeToPin = (lm: MapLandmark, props: ChecklistSheetProps) => {
    props.onClose();
    props.guide.routeTo(lm);
};

function groupRows(rows: Row[], name: (e: CollectibleEntry) => string, here: string | undefined) {
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
        const g = name(r.entry);
        groups.set(g, [...(groups.get(g) ?? []), r]);
    }
    return [...groups.entries()].sort(([a], [b]) => (a === here ? -1 : b === here ? 1 : 0));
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
    const pin = pinOf(entry, props);
    return (
        <div className="collect-body">
            <FactLines
                where={entry.where}
                needsText={needs}
                needItems={entry.needItems?.length ? props.needItems(entry.needItems) : null}
                reward={entry.reward}
            />
            <div className="bomber-actions">
                {entry.mapCell !== undefined && (
                    <button
                        type="button"
                        className="tool-btn"
                        onClick={() => props.onShowCells(entry.mapCell ? [entry.mapCell] : [])}
                    >
                        <IconMap size={13} />
                        <span>Map</span>
                    </button>
                )}
                {pin && (
                    <button
                        type="button"
                        className="tool-btn"
                        onClick={() => routeToPin(pin, props)}
                    >
                        <IconMap size={13} />
                        <span>Show on map</span>
                    </button>
                )}
                {/* a pin not on this map: where it is, as Ref says (ITEMS-50) */}
                {!pin && (
                    <PinAction
                        guide={props.guide}
                        onOtherArea={props.onClose}
                        pinId={entry.pinId}
                        locationId={entry.locationId}
                    />
                )}
                {wayfind && !pin && (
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
    const cell = entry.mapCell;
    const pin = cell === undefined ? pinOf(entry, props) : null;
    /* ITEMS-48: a row with a pin on this map and nothing more to say routes to it, as a
     * mapped row opens the map; one with facts opens them, the map among its actions */
    if (pin && !hasFacts(entry))
        return (
            <div className={`collect-row ${rowClass(status)}`}>
                <button
                    type="button"
                    className="collect-row-head"
                    onClick={() => routeToPin(pin, props)}
                >
                    <RowMarker row={row} props={props} pictured={pictured} />
                    <span className="collect-name">{entry.name}</span>
                    <MapGo label="Show on map" />
                    <RowState status={status} />
                </button>
            </div>
        );
    /* ITEMS-45: a row that is a place on the map, with nothing more to say, opens the map on it;
     * one with facts opens them, the map among its actions */
    if (cell !== undefined && !hasFacts(entry))
        return (
            <div className={`collect-row ${rowClass(status)}`}>
                <button
                    type="button"
                    className="collect-row-head"
                    onClick={() => props.onShowCells([cell])}
                >
                    <RowMarker row={row} props={props} pictured={pictured} />
                    <span className="collect-name">{entry.name}</span>
                    <MapGo label="Show on map" />
                    <RowState status={status} />
                </button>
            </div>
        );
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
}) {
    return (
        <div className="modal-header">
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
                    foundOnly={foundOnly}
                    onClose={props.onClose}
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
                    {groupRows(shown, props.locationName, props.currentLocationName).map(
                        ([group, list]) => (
                            <div key={group} className="collect-group">
                                <PlaceHeading
                                    place={group}
                                    props={props}
                                    rows={rows}
                                    mapped={mapped}
                                    level={scope.level}
                                />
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
                    <UnseenGroup setId={props.set.id} rows={unseen} counted={leftOnly} />
                    {notFoundHidden > 0 && (
                        <p className="empty-note collect-hidden-note">More not found yet</p>
                    )}
                </div>
            </section>
        </div>
    );
}
