import type { EvaluationContext, GameState, GuideStatus, ReferenceEntry } from '@gameslate/sdk';
import { getReferenceEntryStatus } from '@gameslate/sdk';
import type { GuideContext } from '../guide-context.js';
import { entryIconSrc } from '../guide-context.js';
import { useScrolledIntoView } from '../hooks/useScrolledIntoView.js';
import { IconClose } from '../icons.js';
import { PinAction, StatusMark } from './GuideBits.js';
import { EntryDetails, Sequence } from './EntryDetails.js';
import { slotGridColumns } from './slot-columns.js';

/*
 * A Ref section drawn as a game's quest screen: its entries' pictures in a grid, greyed until
 * held, a tap opening the entry below with the cursor on its slot. A slot whose entry isn't
 * revealed yet stays in its place, blank, so the grid keeps the game's shape and gives nothing
 * away.
 */

export interface SlotView {
    entry: ReferenceEntry;
    /** not revealed yet (and the player hasn't asked to see all): a blank slot */
    hidden: boolean;
}

interface GridProps {
    /** the page's one picked slot (a pause menu has one cursor), by entry id */
    selected: string | null;
    onSelect: (entryId: string | null) => void;
    columns: number;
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
    onToggle: () => void;
}) {
    const { entry, hidden } = props.view;
    if (hidden)
        return (
            <div className="slot-cell" role="listitem">
                <span className="mm-mask-slot is-blank" aria-label="Missing" />
            </div>
        );
    const icon = entryIconSrc(props.guide, entry);
    /* named under its icon: songs share one note, so the icon alone doesn't say which */
    return (
        <div className="slot-cell" role="listitem">
            <button
                type="button"
                className={`mm-mask-slot ${SLOT_CLASS[props.status]} ${props.selected ? 'is-selected' : ''}`}
                title={entry.title}
                aria-pressed={props.selected}
                onClick={props.onToggle}
            >
                {icon ? (
                    <img src={icon} alt={entry.title} className="mm-mask-img" loading="lazy" />
                ) : (
                    <span className="mm-mask-fallback">{entry.title}</span>
                )}
            </button>
            {icon && (
                <span className="slot-name" aria-hidden="true">
                    {entry.title}
                </span>
            )}
        </div>
    );
}

function EntrySlotDetail(props: {
    entry: ReferenceEntry;
    status: GuideStatus;
    state: GameState | null;
    ctx: EvaluationContext;
    guide: GuideContext;
    onClose: () => void;
}) {
    const { entry, status, guide } = props;
    const ref = useScrolledIntoView<HTMLDivElement>(entry.id, true);
    return (
        <div className="mm-mask-detail" ref={ref}>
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
                    <PinAction guide={guide} pinId={entry.pinId} locationId={entry.locationId} />
                </div>
            </div>
        </div>
    );
}

export function ReferenceSlotGrid(props: GridProps) {
    const { selected, onSelect, columns, views, state, ctx, guide } = props;
    const statusOf = (e: ReferenceEntry): GuideStatus =>
        state ? getReferenceEntryStatus(e, state, ctx) : 'untracked';
    /* a slot that goes blank again (show all turned off) closes its detail */
    const chosen = views.find(v => v.entry.id === selected && !v.hidden);
    return (
        <>
            <div
                className={`mm-mask-grid ${columns <= 4 ? 'slot-grid-wide' : ''}`}
                style={{ gridTemplateColumns: slotGridColumns(columns, views.length) }}
                data-columns={columns}
                role="list"
            >
                {views.map(v => (
                    <EntrySlot
                        key={v.entry.id}
                        view={v}
                        status={statusOf(v.entry)}
                        guide={guide}
                        selected={chosen?.entry.id === v.entry.id}
                        onToggle={() => onSelect(selected === v.entry.id ? null : v.entry.id)}
                    />
                ))}
            </div>
            {chosen && (
                <EntrySlotDetail
                    entry={chosen.entry}
                    status={statusOf(chosen.entry)}
                    state={state}
                    ctx={ctx}
                    guide={guide}
                    onClose={() => onSelect(null)}
                />
            )}
        </>
    );
}
