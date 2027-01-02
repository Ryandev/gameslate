import type {
    Catalogue,
    CatalogueItem,
    CatalogueLayout,
    CollectibleStatus,
    CounterReading,
    EvaluationContext,
    GameState,
    ReferenceEntry,
} from '@mabelguide/sdk';
import { AskOnly } from '../chat/canAsk.js';
import { AskGuideButton } from './AskGuideButton.js';
import {
    belongsNow,
    createEvaluationContext,
    findCounterChecklist,
    evaluate,
    layoutCounterIds,
    readCounterView,
    referenceNow,
    spoilerKey,
} from '@mabelguide/sdk';
import { UnseenRow, useSpoilers } from './Spoilers.js';
import {
    counterLayoutSpoilerView,
    counterSpoilerView,
    MoreToFind,
    slotGridSpoilers,
    UnseenCounterCard,
    UnseenSlot,
    type SlotGridLayout,
    type SlotGridSpoilers,
} from './inventory-spoilers.js';
import { useId, useState } from 'react';
import { useScrolledIntoView } from '../hooks/useScrolledIntoView.js';
import { IconClose } from '../icons.js';
import type { GuideContext } from '../prompt/guide-context.js';
import type { AskGuide, IconUrl } from './common.js';
import { DoneMark, InlineUnknownCount, UnknownMark } from './GuideBits.js';
import { tileCardFacts, type TileRowFacts, type TileRowSource } from './tile-card-facts.js';
import { TileRowFactLines } from './TileRowFactLines.js';
import { sourceBeyondWhere } from './tile-source-line.js';
import { EntryPinAction } from './RowPinAction.js';
import { EntryDetails } from './EntryDetails.js';
import { slotGridColumns } from './slot-columns.js';
import { CounterIcon, CounterLabelRow, CounterPackReason, packErrorIds } from './CounterIcon.js';
import { Slot, slotCount, slotsHeld } from './SlotTile.js';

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
    /** ITEMS-22: a held slot leaves its grid (a pick-one grid's choices stay) */
    hideFound: boolean;
    /** the lists' rows for the tiles' cards (ITEMS-106); absent: the catalogue's declared rows */
    tileRows?: TileRowSource | undefined;
}

/* Unread is unknown, not none (a dash read as "none"); a value the pack's own format can't show
 * is the pack's fault, not "not tracked". */
function CounterValue({ reading, id }: { reading: CounterReading; id: string }) {
    switch (reading.kind) {
        case 'shown':
            return <span className="counter-val">{reading.view.text}</span>;
        case 'unread':
            return <UnknownMark size={22} className="counter-val is-untracked" />;
        case 'malformed':
            return (
                <span id={id} className="counter-val is-pack-error" title={reading.reason}>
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
    /* ITEMS-41: a counter opens the checklist it names, or the set it totals, once loaded */
    const opensChecklist = (id: string) => {
        const set = findCounterChecklist(catalogue, id);
        return set !== undefined && checklistSets.has(set.id);
    };
    const { scope } = useSpoilers();
    const cardsId = useId();
    const whole = counterLayoutSpoilerView(scope, layout, catalogue, state);
    if (whole === 'withheld') return null;
    if (whole === 'masked') return <UnseenRow revealKey={spoilerKey.layout(layout.id)} />;
    const views = new Map(
        layoutCounterIds(layout, state).map(id => [
            id,
            counterSpoilerView(scope, catalogue, state, id),
        ]),
    );
    const shown = [...views].filter(([, v]) => v !== 'withheld').map(([id]) => id);
    if (shown.length === 0) return null;
    return (
        <div>
            <div className="sec-kicker">
                <span>{layout.title}</span>
            </div>
            <div className="sq-upgrades-grid">
                {shown.map((id, at) => {
                    const counter = catalogue.counters.find(c => c.id === id);
                    if (!counter) return null;
                    /* SPOILERS-18: a card kept back is a "?" with its Reveal, no label or count */
                    if (views.get(id) === 'masked') return <UnseenCounterCard key={id} id={id} />;
                    const reading = readCounterView(counter, state);
                    const icon = iconUrl(counter.icon);
                    const tappable = opensChecklist(id);
                    const ids = packErrorIds(`${cardsId}-${at}`);
                    const body = (
                        <>
                            <div className="counter-top-row">
                                <CounterValue reading={reading} id={ids.value} />
                                {/* an unread value's picture is greyed: in full colour it reads as a
                                    value (F-Zero X's "1ST" on an untracked Place, ITEMS-14) */}
                                <CounterIcon src={icon} muted={reading.kind !== 'shown'} />
                            </div>
                            <CounterLabelRow label={counter.label} opens={tappable} />
                            {reading.kind === 'malformed' && (
                                <CounterPackReason id={ids.reason} fault={reading.fault} />
                            )}
                        </>
                    );
                    return tappable ? (
                        <button
                            key={id}
                            type="button"
                            className="sq-upgrade-card is-tappable"
                            aria-label={`${counter.label} checklist`}
                            aria-describedby={
                                reading.kind === 'malformed' ? ids.describedBy : undefined
                            }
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
 * unread reveal stays hidden, and an entry its `when` leaves out is not the one (QUEST-47). */
function findRevealedItemEntry(
    catalogue: Catalogue,
    itemId: string,
    state: GameState,
    ctx: EvaluationContext,
): ReferenceEntry | undefined {
    const entry = [
        ...(catalogue.itemGuide ?? []).filter(e => belongsNow(e.when, state, ctx)),
        ...referenceNow(catalogue.reference, state, ctx).flatMap(s => s.entries),
    ].find(e => e.item === itemId);
    if (!entry) return undefined;
    return !entry.revealWhen || evaluate(entry.revealWhen, state, ctx) === 'met'
        ? entry
        : undefined;
}

/* a slot's state beside its name in the detail: the tick, the empty ring, or the unknown mark */
function SlotMark({ status }: { status: CollectibleStatus }) {
    if (status === 'collected') return <DoneMark label="Collected" />;
    if (status === 'missing')
        return <span className="guide-mark is-not_done" role="img" aria-label="Uncollected" />;
    return <UnknownMark />;
}

function SlotDetail({
    item,
    entry,
    rowFacts,
    status,
    state,
    ctx,
    guide,
    onClose,
    onAsk,
}: {
    item: CatalogueItem;
    entry: ReferenceEntry | undefined;
    /** the facts of the list row with this item's id (ITEMS-106); what its guide entry does not already say */
    rowFacts: TileRowFacts | undefined;
    state: GameState;
    ctx: EvaluationContext;
    guide: GuideContext;
    status: CollectibleStatus;
    onClose: () => void;
    onAsk: AskGuide;
}) {
    const ref = useScrolledIntoView<HTMLDivElement>(item.id, true);
    const source = sourceBeyondWhere(item.source, [entry?.where, rowFacts?.where]);
    return (
        <div className="mm-mask-detail" ref={ref}>
            <div className="mm-mask-detail-top">
                <div className="mm-mask-detail-title-wrap">
                    <strong>{item.label}</strong>
                    <SlotMark status={status} />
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
                        <EntryPinAction guide={guide} entry={entry} state={state} ctx={ctx} />
                    </div>
                </div>
            )}
            {rowFacts && (
                <TileRowFactLines facts={rowFacts} state={state} ctx={ctx} guide={guide} />
            )}
            {source && <div className="bomber-meta">{source}</div>}
            {status === 'missing' && (
                <AskOnly>
                    <div className="bomber-actions">
                        <AskGuideButton
                            onAsk={() =>
                                onAsk(
                                    `How do I obtain ${item.label}${item.source ? ` (${item.source})` : ''} from my current progress?`,
                                )
                            }
                        />
                    </div>
                </AskOnly>
            )}
        </div>
    );
}

/* SPOILERS-08: at level 1 the count is the number found, with no total */
function SlotCountText({
    slots,
    foundOnly,
}: {
    slots: Parameters<typeof slotCount>[0];
    foundOnly: boolean;
}) {
    const { count, untracked } = slotCount(slots);
    return (
        <InlineUnknownCount
            count={foundOnly ? `${slotsHeld(slots)} found` : count}
            untracked={untracked}
        />
    );
}

/* the count is over every slot, hidden ones included (ITEMS-22) */
function SlotGridHead({
    layout,
    state,
    slots,
    foundOnly,
}: {
    layout: Extract<CatalogueLayout, { kind: 'slotGrid' }>;
    state: GameState;
    slots: Parameters<typeof slotCount>[0];
    foundOnly: boolean;
}) {
    return (
        <div className="sec-kicker">
            <span>{layout.title}</span>
            {/* a pick-one grid is choices, not a collection: no count (ITEMS-19) */}
            {!state.inventory ? (
                <UnknownMark size={16} className="is-untracked" />
            ) : layout.pick === 'one' || layout.count === false ? null : (
                <SlotCountText slots={slots} foundOnly={foundOnly} />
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
    hideFound,
    tileRows,
}: { layout: SlotGridLayout } & Omit<InventoryLayoutsProps, 'onOpenCounter'>) {
    const [selected, setSelected] = useState<string | null>(null);
    const { scope } = useSpoilers();
    const ctx = createEvaluationContext(catalogue, state);
    const grid = slotGridSpoilers(scope, { layout, catalogue, state, ctx, hideFound });
    const chosen = grid.drawn.find(slot => slot.id === selected);
    /* a selected slot that stops applying (the level changed) is deselected, so its detail
     * doesn't reopen when the player comes back */
    if (selected !== null && !chosen) setSelected(null);
    if (grid.view === 'withheld') return null;
    if (grid.view === 'masked')
        return (
            <div className="slot-section">
                <UnseenRow revealKey={spoilerKey.layout(layout.id)} />
            </div>
        );
    /* every slot belongs to other levels, or every one is found and hidden: no empty grid */
    if (grid.drawn.length === 0 && !grid.kept) return null;
    const item = chosen?.view === 'shown' && catalogue.items.find(i => i.id === chosen.id);
    const entry = item ? findRevealedItemEntry(catalogue, item.id, state, ctx) : undefined;
    /* one card, its title inside it, as Missions' sections (ITEMS-20) */
    return (
        <div className="slot-section">
            <SlotGridHead
                layout={layout}
                state={state}
                slots={grid.slots}
                foundOnly={scope.level === 'found'}
            />
            <SlotGridCells
                layout={layout}
                grid={grid}
                selected={selected}
                onToggle={id => setSelected(cur => (cur === id ? null : id))}
                tile={{ catalogue, state, iconUrl }}
            />
            {chosen?.view === 'masked' && (
                <div className="mm-mask-detail">
                    <UnseenRow revealKey={spoilerKey.item(chosen.id)} />
                </div>
            )}
            {chosen && item && (
                <SlotDetail
                    item={item}
                    entry={entry}
                    rowFacts={tileCardFacts({
                        source: tileRows,
                        catalogue,
                        itemId: item.id,
                        state,
                        scope,
                        entry,
                    })}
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

function SlotGridCells(props: {
    layout: SlotGridLayout;
    grid: SlotGridSpoilers;
    selected: string | null;
    onToggle: (id: string) => void;
    tile: Pick<InventoryLayoutsProps, 'catalogue' | 'state' | 'iconUrl'>;
}) {
    const { layout, grid, selected, onToggle } = props;
    return (
        <div
            className={`mm-mask-grid ${layout.columns <= 4 ? 'slot-grid-wide' : ''}`}
            style={{
                gridTemplateColumns: slotGridColumns(
                    layout.columns,
                    grid.drawn.length + (grid.kept ? 1 : 0),
                ),
            }}
            data-columns={layout.columns}
            role="list"
        >
            {grid.drawn.map(({ id, status, view }) =>
                view === 'masked' ? (
                    <UnseenSlot key={id} selected={selected === id} onToggle={() => onToggle(id)} />
                ) : (
                    <Slot
                        key={id}
                        id={id}
                        status={status}
                        pick={layout.pick === 'one'}
                        {...props.tile}
                        selected={selected === id}
                        onToggle={() => onToggle(id)}
                    />
                ),
            )}
            {grid.kept && <MoreToFind />}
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
