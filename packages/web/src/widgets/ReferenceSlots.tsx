import type {
    EvaluationContext,
    GameState,
    GuideStatus,
    ReferenceEntry,
    SpoilerView,
} from '@gameslate/sdk';
import { getReferenceEntryStatus, spoilerKey } from '@gameslate/sdk';
import { UnseenMark, UnseenRow } from './Spoilers.js';
import type { GuideContext } from '../prompt/guide-context.js';
import { entryIconSrc } from '../prompt/guide-context.js';
import { useScrolledIntoView } from '../hooks/useScrolledIntoView.js';
import { IconClose } from '../icons.js';
import { PinAction, StatusMark } from './GuideBits.js';
import { EntryDetails, Sequence } from './EntryDetails.js';
import { slotGridColumns } from './slot-columns.js';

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
    onToggle: () => void;
}) {
    const { entry, view } = props.view;
    if (view === 'withheld')
        return (
            <div className="slot-cell" role="listitem">
                <span className="mm-mask-slot is-blank" aria-label="Missing" />
            </div>
        );
    if (view === 'masked')
        return (
            <div className="slot-cell" role="listitem">
                <button
                    type="button"
                    className={`mm-mask-slot is-unseen ${props.selected ? 'is-selected' : ''}`}
                    aria-label="Not seen yet"
                    aria-pressed={props.selected}
                    onClick={props.onToggle}
                >
                    <UnseenMark />
                </button>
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
    /* a slot that goes blank again (the level lowered) closes its detail */
    const chosen = views.find(v => v.entry.id === selected && v.view !== 'withheld');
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
            {chosen?.view === 'masked' && (
                <div className="mm-mask-detail">
                    <UnseenRow revealKey={spoilerKey.reference(props.sectionId, chosen.entry.id)} />
                </div>
            )}
            {chosen?.view === 'shown' && (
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
