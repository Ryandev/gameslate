import type { CollectibleEntry, CollectibleStatus, MapLandmark } from '@mabelguide/sdk';
import { AskOnly } from '../chat/canAsk.js';
import { useState } from 'react';
import { IconChat, IconMap, IconRoute } from '../icons.js';
import type { ChecklistSheetProps } from './ChecklistSheet.js';
import { hasFacts, MapGo } from './ChecklistMapParts.js';
import type { ChecklistRow as Row } from './checklist-rows.js';
import { needsWords } from './needs-words.js';
import { CollectDot, CollectPicture } from './CollectMark.js';
import { FactLines } from './FactLines.js';
import { DoneMark, PinAction, UnknownMark } from './GuideBits.js';
import { listOpenedBy, OpensGo } from './ChecklistStack.js';

/* ITEMS-48: the pin a row names, when it is on the map the player is on */
const pinOf = (entry: CollectibleEntry, props: ChecklistSheetProps) =>
    entry.pinId ? props.guide.pinHere(entry.pinId, entry.locationId) : null;

/* the sheet shuts over the map, as a wayfind does */
const routeToPin = (lm: MapLandmark, props: ChecklistSheetProps) => {
    props.onClose();
    props.guide.routeTo(lm);
};

function ChecklistRowBody({
    entry,
    props,
}: {
    entry: CollectibleEntry;
    props: ChecklistSheetProps;
}) {
    const needs = needsWords(entry.needs, props.set.factLabels);
    const wayfind = props.findWayfind(entry);
    const pin = pinOf(entry, props);
    const opens = listOpenedBy(entry, props);
    return (
        <div className="collect-body">
            <FactLines
                where={entry.where}
                needsText={needs}
                needItems={entry.needItems?.length ? props.needItems(entry.needItems) : null}
                reward={entry.reward}
                labels={props.set.factLabels}
            />
            <div className="bomber-actions">
                {opens !== null && (
                    <button
                        type="button"
                        className="tool-btn"
                        onClick={() => props.onOpenList?.(opens)}
                    >
                        <span>Open list</span>
                    </button>
                )}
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
                <AskOnly>
                    <button
                        type="button"
                        className="tool-btn"
                        onClick={() => props.onAsk(entry, needs)}
                    >
                        <IconChat />
                        <span>Ask in Chat</span>
                    </button>
                </AskOnly>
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

/* ITEMS-86, ITEMS-89: a row that opens a list keeps its map action beside the arrow, as a second
 * control (a button can't nest in the row's button) */
function OpensRow({
    row,
    props,
    pictured,
    opens,
    pin,
}: {
    row: Row;
    props: ChecklistSheetProps;
    pictured: boolean;
    opens: string;
    pin: MapLandmark | null;
}) {
    const { entry, status } = row;
    const cell = entry.mapCell;
    const toMap = pin
        ? () => routeToPin(pin, props)
        : cell
          ? () => props.onShowCells([cell])
          : null;
    return (
        <div className={`collect-row ${rowClass(status)}`}>
            <button
                type="button"
                className="collect-row-head"
                onClick={() => props.onOpenList?.(opens)}
            >
                <RowMarker row={row} props={props} pictured={pictured} />
                <span className="collect-name">{entry.name}</span>
                <OpensGo label="Opens a list" />
                <RowState status={status} />
            </button>
            {toMap && (
                <button
                    type="button"
                    className="tool-btn icon-only"
                    aria-label="Show on map"
                    onClick={toMap}
                >
                    <IconMap size={13} />
                </button>
            )}
        </div>
    );
}

export function ChecklistRow({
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
    const opens = listOpenedBy(entry, props);
    /* ITEMS-86: a row that opens another list, with nothing more to say, opens it; one with facts
     * opens them, the list among its actions */
    if (opens !== null && !hasFacts(entry))
        return <OpensRow row={row} props={props} pictured={pictured} opens={opens} pin={pin} />;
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
