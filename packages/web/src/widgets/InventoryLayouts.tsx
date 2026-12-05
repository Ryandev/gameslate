import type { Catalogue, CatalogueItem, CatalogueLayout, GameState } from '@gameslate/sdk';
import { findItemCount, getCounterView, layoutCounterIds } from '@gameslate/sdk';
import { useState } from 'react';
import { IconClose } from '../icons.js';
import type { AskGuide, IconUrl } from './common.js';

export interface InventoryLayoutsProps {
    catalogue: Catalogue;
    state: GameState;
    iconUrl: IconUrl;
    onAsk: AskGuide;
    /** counter id → opens the collectible checklist that this counter totals */
    onOpenCounter: (counterId: string) => void;
}

function CounterCards({
    layout,
    catalogue,
    state,
    iconUrl,
    onOpenCounter,
}: { layout: Extract<CatalogueLayout, { kind: 'counters' }> } & Omit<
    InventoryLayoutsProps,
    'onAsk'
>) {
    const opensChecklist = new Set(catalogue.collectibles.map(c => c.counter).filter(Boolean));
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
                    const view = getCounterView(counter, state);
                    const icon = iconUrl(counter.icon);
                    const tappable = opensChecklist.has(id);
                    const body = (
                        <>
                            <div className="counter-top-row">
                                <span className="counter-val">{view ? view.text : '—'}</span>
                                {icon && (
                                    <img
                                        src={icon}
                                        alt=""
                                        className="counter-hd-icon"
                                        loading="lazy"
                                    />
                                )}
                            </div>
                            <div className="counter-lbl">{counter.label}</div>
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

function SlotDetail({
    item,
    owned,
    onClose,
    onAsk,
}: {
    item: CatalogueItem;
    owned: boolean;
    onClose: () => void;
    onAsk: AskGuide;
}) {
    return (
        <div className="mm-mask-detail">
            <div className="mm-mask-detail-top">
                <div className="mm-mask-detail-title-wrap">
                    <strong>{item.label}</strong>
                    <span className={`bomber-badge ${owned ? 'is-done-pill' : 'is-soon-pill'}`}>
                        {owned ? 'Collected' : 'Uncollected'}
                    </span>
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
            {item.source && <div className="bomber-meta">{item.source}</div>}
            {!owned && (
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

function Slot({
    id,
    catalogue,
    state,
    iconUrl,
    selected,
    onToggle,
}: {
    id: string;
    catalogue: Catalogue;
    state: GameState;
    iconUrl: IconUrl;
    selected: boolean;
    onToggle: () => void;
}) {
    const it = catalogue.items.find(i => i.id === id);
    const has = state.inventory.includes(id);
    const icon = iconUrl(it?.icon);
    const label = it?.label ?? id;
    /* an owned, counted item whose count isn't read shows ×?: unknown, not none */
    const count = it?.count && has ? (findItemCount(it, state) ?? '?') : undefined;
    return (
        <button
            type="button"
            className={`mm-mask-slot ${has ? 'is-owned' : 'is-missing'} ${selected ? 'is-selected' : ''}`}
            title={label}
            onClick={onToggle}
        >
            {icon ? (
                <img src={icon} alt={label} className="mm-mask-img" loading="lazy" />
            ) : (
                <span className="mm-mask-fallback">{it?.short ?? label}</span>
            )}
            {count !== undefined && <span className="slot-count">×{count}</span>}
        </button>
    );
}

function SlotGrid({
    layout,
    catalogue,
    state,
    iconUrl,
    onAsk,
}: { layout: Extract<CatalogueLayout, { kind: 'slotGrid' }> } & Omit<
    InventoryLayoutsProps,
    'onOpenCounter'
>) {
    const [selected, setSelected] = useState<string | null>(null);
    const owned = layout.slots.filter(id => state.inventory.includes(id)).length;
    const item = selected ? catalogue.items.find(i => i.id === selected) : undefined;
    const itemOwned = item ? state.inventory.includes(item.id) : false;
    return (
        <div>
            <div className="sec-kicker">
                <span>{layout.title}</span>
                <span>
                    {owned}/{layout.slots.length}
                </span>
            </div>
            <div
                className={`mm-mask-grid ${layout.columns <= 4 ? 'slot-grid-wide' : ''}`}
                style={{ gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))` }}
                role="list"
            >
                {layout.slots.map(id => (
                    <Slot
                        key={id}
                        id={id}
                        catalogue={catalogue}
                        state={state}
                        iconUrl={iconUrl}
                        selected={selected === id}
                        onToggle={() => setSelected(cur => (cur === id ? null : id))}
                    />
                ))}
            </div>
            {item && (
                <SlotDetail
                    item={item}
                    owned={itemOwned}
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
