import type { Catalogue, CollectibleStatus, GameState, SlotView } from '@mabelguide/sdk';
import { findItemCount } from '@mabelguide/sdk';
import type { IconUrl } from './common.js';

const SLOT_CLASS: Record<CollectibleStatus, string> = {
    collected: 'is-owned',
    missing: 'is-missing',
    untracked: 'is-untracked',
};

/* ITEMS-19: in a pick-one grid (who's playing) the others aren't missing, only not chosen: drawn
 * plain, and the chosen one marked */
const PICK_CLASS: Record<CollectibleStatus, string> = {
    collected: 'is-owned is-picked',
    missing: 'is-choice',
    untracked: 'is-untracked',
};

/* what a long press or a screen reader says beyond the name */
function slotTitle(label: string, status: CollectibleStatus, pick: boolean): string {
    if (status === 'untracked') return `${label} (not tracked)`;
    return pick && status === 'collected' ? `${label} (chosen)` : label;
}

function slotClasses(slot: {
    status: CollectibleStatus;
    pick: boolean;
    selected: boolean;
    inUse: boolean;
}): string {
    const { status, pick, selected, inUse } = slot;
    return [
        'mm-mask-slot',
        (pick ? PICK_CLASS : SLOT_CLASS)[status],
        selected ? 'is-selected' : '',
        inUse ? 'is-in-use' : '',
    ]
        .filter(Boolean)
        .join(' ');
}

/** One item's slot: its picture (or its name until the picture is built), greyed when not held. */
export function Slot({
    id,
    status,
    pick,
    catalogue,
    state,
    iconUrl,
    selected,
    onToggle,
}: {
    id: string;
    status: CollectibleStatus;
    /** a pick-one grid's slot: chosen or not, never missing */
    pick: boolean;
    catalogue: Catalogue;
    state: GameState;
    iconUrl: IconUrl;
    selected: boolean;
    onToggle: () => void;
}) {
    const it = catalogue.items.find(i => i.id === id);
    const has = status === 'collected';
    const icon = iconUrl(it?.icon);
    const label = it?.label ?? id;
    /* an owned, counted item whose count isn't read shows ×?: unknown, not none */
    const count = it?.count && has ? (findItemCount(it, state) ?? '?') : undefined;
    /* ITEMS-115: the rim is drawn by the class, and only a screen reader is told in words */
    const inUse = state.equipped === id;
    return (
        <button
            type="button"
            className={slotClasses({ status, pick, selected, inUse })}
            title={slotTitle(label, status, pick)}
            aria-pressed={pick ? has : undefined}
            onClick={onToggle}
        >
            {icon ? (
                <img src={icon} alt={label} className="mm-mask-img" loading="lazy" />
            ) : (
                <span className="mm-mask-fallback">{it?.short ?? label}</span>
            )}
            {count !== undefined && <span className="slot-count">×{count}</span>}
            {inUse && (
                <>
                    {' '}
                    <span className="visually-hidden">in use</span>
                </>
            )}
        </button>
    );
}

/**
 * "owned/known", over the slots known to apply here and known held or not. A slot not known to
 * apply (it may belong to another level), or whose item isn't read, isn't in the total, so the
 * count says how many it leaves out rather than claim a total it can't know: "1/1 · 1" and the
 * unknown mark. A chain known to hold some stage is owned, whichever stage it is.
 */
export function slotCount(slots: SlotView[]): { count: string; untracked: number } {
    const known = slots.filter(slot => slot.applies === 'yes' && slot.held !== 'unknown');
    return { count: `${slotsHeld(slots)}/${known.length}`, untracked: slots.length - known.length };
}

/** How many of a grid's slots are held, for a count with no total (SPOILERS-08). */
export function slotsHeld(slots: SlotView[]): number {
    return slots.filter(slot => slot.applies === 'yes' && slot.held === 'met').length;
}
