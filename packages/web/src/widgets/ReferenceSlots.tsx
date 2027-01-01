import { Fragment, useRef } from 'react';
import type {
    EvaluationContext,
    GameState,
    GuideStatus,
    ReferenceEntry,
    SpoilerView,
} from '@mabelguide/sdk';
import { getReferenceEntryStatus, spoilerKey } from '@mabelguide/sdk';
import { UnseenMark, UnseenRow } from './Spoilers.js';
import type { GuideContext } from '../prompt/guide-context.js';
import { entryIconSrc } from '../prompt/guide-context.js';
import { IconClose } from '../icons.js';
import { StatusMark } from './GuideBits.js';
import { EntryPinAction } from './RowPinAction.js';
import { EntryDetails, Sequence } from './EntryDetails.js';
import { useGridColumns } from '../hooks/useGridColumns.js';
import { slotGridColumns } from './slot-columns.js';
import { detailsAfter, tipPercent } from './actorGridLayout.js';
import { RowDetails, useKeepInPlace } from './RowDetails.js';
import { TileName, tileNameStyle } from './TileName.js';

/*
 * A Ref section drawn as a game's quest screen: its entries' pictures in a grid, greyed until
 * held, a tap opening the entry below with the cursor on its slot. An entry the spoiler level
 * keeps back stays in its place, so the grid keeps the game's shape: a "?" with its Reveal at
 * level 2, blank at level 1 (SPOILERS-11, QUEST-06).
 */

export interface SlotView {
    entry: ReferenceEntry;
    /** still locked, drawn at level 3: greyed */
    locked: boolean;
    /** what the game's spoiler level draws of it */
    view: SpoilerView;
}

interface GridProps {
    /** the page's one picked slot (a pause menu has one cursor), by entry id */
    selected: string | null;
    onSelect: (entryId: string | null) => void;
    columns: number;
    /** the section's id, for an entry's Reveal (`spoilerKey.reference`) */
    sectionId: string;
    views: SlotView[];
    state: GameState | null;
    ctx: EvaluationContext;
    guide: GuideContext;
}

const SLOT_CLASS: Record<GuideStatus, string> = {
    done: 'is-owned',
    not_done: 'is-missing',
    untracked: 'is-untracked',
};

function EntrySlot(props: {
    view: SlotView;
    status: GuideStatus;
    guide: GuideContext;
    selected: boolean;
    onToggle: (el: HTMLElement) => void;
    /** what reaches the DOM: the entry's id only while it is drawn, else a place (QUEST-89) */
    domKey: string;
}) {
    const { entry, view } = props.view;
    if (view === 'withheld')
        return (
            <div className="slot-cell" role="listitem" data-tile={props.domKey}>
                <span className="mm-mask-slot is-blank" aria-label="Missing" />
            </div>
        );
    if (view === 'masked')
        return (
            <div className="slot-cell" role="listitem" data-tile={props.domKey}>
                <button
                    type="button"
                    className={`mm-mask-slot is-unseen ${props.selected ? 'is-selected' : ''}`}
                    aria-label="Not seen yet"
                    aria-pressed={props.selected}
                    onClick={e => props.onToggle(e.currentTarget)}
                >
                    <UnseenMark />
                </button>
            </div>
        );
    const icon = entryIconSrc(props.guide, entry);
    /* named under its icon: songs share one note, so the icon alone doesn't say which */
    return (
        <div className="slot-cell" role="listitem" data-tile={props.domKey}>
            <button
                type="button"
                className={`mm-mask-slot ${SLOT_CLASS[props.status]} ${props.selected ? 'is-selected' : ''}`}
                title={entry.title}
                aria-pressed={props.selected}
                onClick={e => props.onToggle(e.currentTarget)}
            >
                {icon ? (
                    <img src={icon} alt={entry.title} className="mm-mask-img" loading="lazy" />
                ) : (
                    <span className="mm-mask-fallback">{entry.title}</span>
                )}
            </button>
            {icon && <SlotName title={entry.title} />}
        </div>
    );
}

/** The name under a slot's picture. */
export function SlotName({ title }: { title: string }) {
    return (
        <span className="slot-name" aria-hidden="true" style={tileNameStyle(title)}>
            <TileName name={title} />
        </span>
    );
}

function EntrySlotDetail(props: {
    entry: ReferenceEntry;
    status: GuideStatus;
    state: GameState | null;
    ctx: EvaluationContext;
    guide: GuideContext;
    tip: number;
    onClose: () => void;
}) {
    const { entry, status, guide } = props;
    return (
        <RowDetails
            scrollKey={entry.id}
            tip={props.tip}
            className="mm-mask-detail"
            label={`${entry.title}, details`}
        >
            <div className="mm-mask-detail-top">
                <div className="mm-mask-detail-title-wrap">
                    <strong>{entry.title}</strong>
                    <StatusMark status={status} kind="item" />
                </div>
                <button
                    type="button"
                    className="plain-icon-btn"
                    aria-label="Close details"
                    onClick={props.onClose}
                >
                    <IconClose />
                </button>
            </div>
            <div className="slot-detail-guide">
                {entry.sequence && <Sequence steps={entry.sequence} />}
                {entry.summary && !entry.uses && (
                    <p className="slot-detail-text">{entry.summary}</p>
                )}
                <EntryDetails entry={entry} state={props.state} ctx={props.ctx} guide={guide} />
                <div className="guide-acts">
                    <EntryPinAction
                        guide={guide}
                        entry={entry}
                        state={props.state}
                        ctx={props.ctx}
                    />
                </div>
            </div>
        </RowDetails>
    );
}

export function ReferenceSlotGrid(props: GridProps) {
    const { selected, onSelect, columns, views, state, ctx, guide } = props;
    const grid = useRef<HTMLDivElement>(null);
    const statusOf = (e: ReferenceEntry): GuideStatus =>
        state ? getReferenceEntryStatus(e, state, ctx) : 'untracked';
    /* a slot that goes blank again (the level lowered) closes its detail */
    const chosen = views.find(v => v.entry.id === selected && v.view !== 'withheld');
    const remember = useKeepInPlace(grid, chosen?.entry.id ?? null);
    /* QUEST-88: the details open under the tapped slot's row, as the enemy grid's do: by the
     * columns the browser drew (a narrow screen's rules may differ from the declared ones) */
    const across = useGridColumns(grid);
    /* QUEST-89: a held-back slot's id may be its name, so only a drawn one's reaches the DOM */
    const domKey = (v: SlotView, i: number) => (v.view === 'shown' ? v.entry.id : `slot-${i}`);
    const at = chosen ? views.indexOf(chosen) : -1;
    const after = at >= 0 ? detailsAfter(at, across, views.length) : -1;
    const tip = tipPercent(Math.max(at, 0), across);
    return (
        <div
            ref={grid}
            className={`mm-mask-grid ${columns <= 4 ? 'slot-grid-wide' : ''}`}
            style={{ gridTemplateColumns: slotGridColumns(columns, views.length) }}
            data-columns={columns}
            role="list"
        >
            {views.map((v, i) => (
                <Fragment key={v.entry.id}>
                    <EntrySlot
                        view={v}
                        status={statusOf(v.entry)}
                        guide={guide}
                        selected={chosen?.entry.id === v.entry.id}
                        domKey={domKey(v, i)}
                        onToggle={el => {
                            remember(domKey(v, i), el);
                            onSelect(selected === v.entry.id ? null : v.entry.id);
                        }}
                    />
                    {chosen && i === after && (
                        <div className="slot-details-row" role="listitem">
                            {chosen.view === 'masked' && (
                                <RowDetails
                                    scrollKey={chosen.entry.id}
                                    tip={tip}
                                    className="mm-mask-detail"
                                    label="Not seen yet"
                                >
                                    <UnseenRow
                                        domKey={domKey(chosen, at)}
                                        revealKey={spoilerKey.reference(
                                            props.sectionId,
                                            chosen.entry.id,
                                        )}
                                    />
                                </RowDetails>
                            )}
                            {chosen.view === 'shown' && (
                                <EntrySlotDetail
                                    entry={chosen.entry}
                                    status={statusOf(chosen.entry)}
                                    state={state}
                                    ctx={ctx}
                                    guide={guide}
                                    tip={tip}
                                    onClose={() => onSelect(null)}
                                />
                            )}
                        </div>
                    )}
                </Fragment>
            ))}
        </div>
    );
}
