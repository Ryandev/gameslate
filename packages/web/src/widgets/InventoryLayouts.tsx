import type {
    Catalogue,
    CatalogueItem,
    CatalogueLayout,
    CollectibleStatus,
    CounterReading,
    EvaluationContext,
    GameState,
    ReferenceEntry,
    SlotView,
} from '@gameslate/sdk';
import {
    createEvaluationContext,
    evaluate,
    layoutCounterIds,
    layoutSlotViews,
    readCounterView,
} from '@gameslate/sdk';
import { useState } from 'react';
import { useScrolledIntoView } from '../hooks/useScrolledIntoView.js';
import { IconClose } from '../icons.js';
import type { GuideContext } from '../guide-context.js';
import type { AskGuide, IconUrl } from './common.js';
import { DoneMark, PinAction } from './GuideBits.js';
import { EntryDetails } from './EntryDetails.js';
import { slotGridColumns } from './slot-columns.js';
import { CounterIcon, CounterLabelRow } from './CounterIcon.js';
import { Slot, slotCountText } from './SlotTile.js';

const SLOT_STATUS = { met: 'collected', unmet: 'missing', unknown: 'untracked' } as const;

/* an inventory the game isn't reporting (a menu), or a slot not known to apply now, is
 * untracked, never missing */
const slotStatus = (slot: SlotView, state: GameState): CollectibleStatus =>
    slot.applies === 'yes' ? SLOT_STATUS[evaluate({ has: slot.id }, state)] : 'untracked';

const SLOT_PILL: Record<CollectibleStatus, { text: string; className: string }> = {
    collected: { text: 'Collected', className: 'is-done-pill' },
    missing: { text: 'Uncollected', className: 'is-soon-pill' },
    untracked: { text: 'Not tracked', className: 'is-muted-pill' },
};

export interface InventoryLayoutsProps {
    catalogue: Catalogue;
    state: GameState;
    iconUrl: IconUrl;
    onAsk: AskGuide;
    /** counter id → opens the collectible checklist that this counter totals */
    onOpenCounter: (counterId: string) => void;
    /** the collectible sets whose entries are loaded: a counter opens only one of these */
    checklistSets: ReadonlySet<string>;
    /** a tapped slot shows its item's guide entry: needs, and the pin to route to */
    guide: GuideContext;
    /** ITEMS-12: an item not found yet is an empty slot, its picture, name and entry withheld */
    hideNotFound?: boolean;
    /** ITEMS-22: a held slot leaves its grid (a pick-one grid's choices stay) */
    hideFound?: boolean;
}

/* Unread is unknown, not none (a dash read as "none"); a value the pack's own format can't show
 * is the pack's fault, not "not tracked". */
function CounterValue({ reading }: { reading: CounterReading }) {
    switch (reading.kind) {
        case 'shown':
            return <span className="counter-val">{reading.view.text}</span>;
        case 'unread':
            return <span className="counter-val is-untracked">Not tracked</span>;
        case 'malformed':
            return (
                <span className="counter-val is-pack-error" title={reading.reason}>
                    Pack error
                </span>
            );
    }
}

function CounterCards({
    layout,
    catalogue,
    state,
    iconUrl,
    onOpenCounter,
    checklistSets,
}: { layout: Extract<CatalogueLayout, { kind: 'counters' }> } & Omit<
    InventoryLayoutsProps,
    'onAsk'
>) {
    const opensChecklist = new Set(
        catalogue.collectibles.filter(c => checklistSets.has(c.id)).map(c => c.counter),
    );
    const shown = layoutCounterIds(layout, state);
    if (shown.length === 0) return null;
    return (
        <div>
            <div className="sec-kicker">
                <span>{layout.title}</span>
            </div>
            <div className="sq-upgrades-grid">
                {shown.map(id => {
                    const counter = catalogue.counters.find(c => c.id === id);
                    if (!counter) return null;
                    const reading = readCounterView(counter, state);
                    const icon = iconUrl(counter.icon);
                    const tappable = opensChecklist.has(id);
                    const body = (
                        <>
                            <div className="counter-top-row">
                                <CounterValue reading={reading} />
                                {/* an unread value's picture is greyed: in full colour it reads as a
                                    value (F-Zero X's "1ST" on an untracked Place, ITEMS-14) */}
                                <CounterIcon src={icon} muted={reading.kind !== 'shown'} />
                            </div>
                            <CounterLabelRow label={counter.label} opens={tappable} />
                        </>
                    );
                    return tappable ? (
                        <button
                            key={id}
                            type="button"
                            className="sq-upgrade-card is-tappable"
                            aria-label={`${counter.label} checklist`}
                            onClick={() => onOpenCounter(id)}
                        >
                            {body}
                        </button>
                    ) : (
                        <div key={id} className="sq-upgrade-card">
                            {body}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

/** An item's guide entry (the item guide's, else a Ref row's), once the player may see it: an
 * unread reveal stays hidden. */
function findRevealedItemEntry(
    catalogue: Catalogue,
    itemId: string,
    state: GameState,
    ctx: EvaluationContext,
): ReferenceEntry | undefined {
    const entry = [
        ...(catalogue.itemGuide ?? []),
        ...catalogue.reference.flatMap(s => s.entries),
    ].find(e => e.item === itemId);
    if (!entry) return undefined;
    return !entry.revealWhen || evaluate(entry.revealWhen, state, ctx) === 'met'
        ? entry
        : undefined;
}

/* a tick for held, a ring for missing (not yet, not a warning), words only for untracked */
function SlotMark({
    status,
    text,
    className,
}: {
    status: CollectibleStatus;
    text: string;
    className: string;
}) {
    if (status === 'collected') return <DoneMark label={text} />;
    if (status === 'missing')
        return <span className="guide-mark is-not_done" role="img" aria-label={text} />;
    return <span className={`bomber-badge ${className}`}>{text}</span>;
}

function SlotDetail({
    item,
    entry,
    status,
    state,
    ctx,
    guide,
    onClose,
    onAsk,
}: {
    item: CatalogueItem;
    entry: ReferenceEntry | undefined;
    state: GameState;
    ctx: EvaluationContext;
    guide: GuideContext;
    status: CollectibleStatus;
    onClose: () => void;
    onAsk: AskGuide;
}) {
    const pill = SLOT_PILL[status];
    const ref = useScrolledIntoView<HTMLDivElement>(item.id, true);
    return (
        <div className="mm-mask-detail" ref={ref}>
            <div className="mm-mask-detail-top">
                <div className="mm-mask-detail-title-wrap">
                    <strong>{item.label}</strong>
                    <SlotMark status={status} text={pill.text} className={pill.className} />
                </div>
                <button
                    type="button"
                    className="plain-icon-btn"
                    aria-label="Close details"
                    onClick={onClose}
                >
                    <IconClose />
                </button>
            </div>
            {entry && (
                <div className="slot-detail-guide">
                    {/* with its uses listed, the summary would say them twice */}
                    {entry.summary && !entry.uses && (
                        <p className="slot-detail-text">{entry.summary}</p>
                    )}
                    <EntryDetails entry={entry} state={state} ctx={ctx} guide={guide} />
                    <div className="guide-acts">
                        <PinAction
                            guide={guide}
                            pinId={entry.pinId}
                            locationId={entry.locationId}
                        />
                    </div>
                </div>
            )}
            {item.source && <div className="bomber-meta">{item.source}</div>}
            {status === 'missing' && (
                <div className="bomber-actions">
                    <button
                        type="button"
                        className="bomber-ask-btn"
                        onClick={() =>
                            onAsk(
                                `How do I obtain ${item.label}${item.source ? ` (${item.source})` : ''} from my current progress?`,
                            )
                        }
                    >
                        Ask Guide
                    </button>
                </div>
            )}
        </div>
    );
}

/* the count is over every slot, hidden ones included (ITEMS-22) */
function SlotGridHead({
    layout,
    state,
    slots,
}: {
    layout: Extract<CatalogueLayout, { kind: 'slotGrid' }>;
    state: GameState;
    slots: Parameters<typeof slotCountText>[0];
}) {
    return (
        <div className="sec-kicker">
            <span>{layout.title}</span>
            {/* a pick-one grid is choices, not a collection: no count (ITEMS-19) */}
            {!state.inventory ? (
                <span className="is-untracked">Not tracked</span>
            ) : layout.pick === 'one' ? null : (
                <span>{slotCountText(slots)}</span>
            )}
        </div>
    );
}

function SlotGrid({
    layout,
    catalogue,
    state,
    iconUrl,
    onAsk,
    guide,
    hideNotFound,
    hideFound,
}: { layout: Extract<CatalogueLayout, { kind: 'slotGrid' }> } & Omit<
    InventoryLayoutsProps,
    'onOpenCounter'
>) {
    const [selected, setSelected] = useState<string | null>(null);
    const ctx = createEvaluationContext(catalogue, state);
    const slots = layoutSlotViews(layout, state, ctx).map(slot => ({
        ...slot,
        status: slotStatus(slot, state),
    }));
    /* unknown isn't "not found": an unread slot keeps its picture (fail-loud) */
    const blank = (status: CollectibleStatus) => Boolean(hideNotFound) && status === 'missing';
    /* the head's count stays over every slot; only the drawn ones are filtered (ITEMS-22) */
    const drawn =
        hideFound && layout.pick !== 'one'
            ? slots.filter(slot => slot.status !== 'collected')
            : slots;
    const chosen = drawn.find(slot => slot.id === selected && !blank(slot.status));
    /* a selected slot that stops applying (the level changed) is deselected, so its detail
     * doesn't reopen when the player comes back */
    if (selected !== null && !chosen) setSelected(null);
    /* every slot belongs to other levels, or every one is found and hidden: no empty grid */
    if (drawn.length === 0) return null;
    const item = chosen && catalogue.items.find(i => i.id === chosen.id);
    /* one card, its title inside it, as Missions' sections (ITEMS-20) */
    return (
        <div className="slot-section">
            <SlotGridHead layout={layout} state={state} slots={slots} />
            <div
                className={`mm-mask-grid ${layout.columns <= 4 ? 'slot-grid-wide' : ''}`}
                style={{
                    gridTemplateColumns: slotGridColumns(layout.columns, drawn.length),
                }}
                data-columns={layout.columns}
                role="list"
            >
                {drawn.map(({ id, status }) =>
                    blank(status) ? (
                        <span
                            key={id}
                            className="mm-mask-slot is-blank"
                            role="listitem"
                            aria-label="Missing"
                        />
                    ) : (
                        <Slot
                            key={id}
                            id={id}
                            status={status}
                            pick={layout.pick === 'one'}
                            catalogue={catalogue}
                            state={state}
                            iconUrl={iconUrl}
                            selected={selected === id}
                            onToggle={() => setSelected(cur => (cur === id ? null : id))}
                        />
                    ),
                )}
            </div>
            {chosen && item && (
                <SlotDetail
                    item={item}
                    entry={findRevealedItemEntry(catalogue, item.id, state, ctx)}
                    state={state}
                    ctx={ctx}
                    guide={guide}
                    status={chosen.status}
                    onClose={() => setSelected(null)}
                    onAsk={onAsk}
                />
            )}
        </div>
    );
}

/** A pack's inventory layouts (counter cards, slot grids), in catalogue order. */
export function InventoryLayouts(props: InventoryLayoutsProps) {
    return (
        <>
            {props.catalogue.inventoryLayouts.map(layout =>
                layout.kind === 'counters' ? (
                    <CounterCards key={layout.id} layout={layout} {...props} />
                ) : (
                    <SlotGrid key={layout.id} layout={layout} {...props} />
                ),
            )}
        </>
    );
}
