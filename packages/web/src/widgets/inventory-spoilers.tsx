import {
    createEvaluationContext,
    evaluate,
    layoutSlotViews,
    readCounterView,
    spoilerKey,
    type Catalogue,
    type CatalogueLayout,
    type CollectibleStatus,
    type EvaluationContext,
    type GameState,
    type SpoilerView,
} from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { foundOf, RevealButton, UnseenMark } from './Spoilers.js';

/*
 * What the spoiler level draws of Items' cards and grids (SPOILERS-08, SPOILERS-18): each card,
 * grid and slot drawn, a "?" with its Reveal, or left out.
 */

/** SPOILERS-18: a counter card is seen once its value is above nought, or its pack's reveal (or
 * its set's) holds. */
export function counterSpoilerView(
    scope: SpoilerScope,
    catalogue: Catalogue,
    state: GameState,
    id: string,
): SpoilerView {
    const counter = catalogue.counters.find(c => c.id === id);
    if (!counter) return 'shown';
    const reading = readCounterView(counter, state);
    /* a set's card is the counter that totals it: the set's reveal holds it too */
    const reveal =
        counter.revealWhen ?? catalogue.collectibles.find(c => c.counter === id)?.revealWhen;
    /* SPOILERS-40: a `{ mission }` reveal resolves against the catalogue */
    const ctx = createEvaluationContext(catalogue, state);
    return scope.view(
        spoilerKey.counter(id),
        {
            found: reading.kind === 'shown' && reading.view.value > 0 ? 'met' : 'none',
            safe: reveal ? evaluate(reveal, state, ctx) : undefined,
            kind: 'title',
        },
        [counter.label],
    );
}

/** ITEMS-89: whether a row may open a checklist set. A set with a `revealWhen` is seen only where
 * its counter card is (SPOILERS-18), else once the reveal holds, or at level 3. */
export function checklistSetOpenable(
    scope: SpoilerScope,
    catalogue: Catalogue,
    state: GameState,
    setId: string,
): boolean {
    const set = catalogue.collectibles.find(c => c.id === setId);
    if (!set) return false;
    if (set.revealWhen === undefined) return true;
    if (set.counter !== undefined) {
        return counterSpoilerView(scope, catalogue, state, set.counter) === 'shown';
    }
    if (scope.level === 'all') return true;
    return evaluate(set.revealWhen, state, createEvaluationContext(catalogue, state)) === 'met';
}

/** SPOILERS-37: whether Items draws a counter by name: its card is shown, and some counters row
 * that lists it is drawn, not masked or left out. A counter no row lists has only its card. */
export function counterNamedByItems(
    scope: SpoilerScope,
    catalogue: Catalogue,
    state: GameState,
    id: string,
): boolean {
    if (counterSpoilerView(scope, catalogue, state, id) !== 'shown') return false;
    const rows = catalogue.inventoryLayouts.filter(
        (l): l is Extract<CatalogueLayout, { kind: 'counters' }> =>
            l.kind === 'counters' && l.counters.includes(id),
    );
    return (
        rows.length === 0 ||
        rows.some(row => counterLayoutSpoilerView(scope, row, catalogue, state) === 'shown')
    );
}

export type SlotGridLayout = Extract<CatalogueLayout, { kind: 'slotGrid' }>;

/* SPOILERS-08, SPOILERS-18: a layout is seen once something in it is found (a slot held, a
 * counter above nought), or its pack's reveal holds */
function layoutSpoilerView(
    scope: SpoilerScope,
    layout: CatalogueLayout,
    read: { state: GameState; ctx: EvaluationContext; found: boolean },
): SpoilerView {
    return scope.view(
        spoilerKey.layout(layout.id),
        {
            found: read.found ? 'met' : 'none',
            safe: layout.revealWhen ? evaluate(layout.revealWhen, read.state, read.ctx) : undefined,
            kind: 'title',
        },
        [layout.title],
    );
}

/** SPOILERS-18: a row of counters as a whole: drawn, one "?" row, or left out. */
export function counterLayoutSpoilerView(
    scope: SpoilerScope,
    layout: Extract<CatalogueLayout, { kind: 'counters' }>,
    catalogue: Catalogue,
    state: GameState,
): SpoilerView {
    const counted = layout.counters.some(id => {
        const counter = catalogue.counters.find(c => c.id === id);
        if (!counter) return false;
        const reading = readCounterView(counter, state);
        return reading.kind === 'shown' && reading.view.value > 0;
    });
    /* SPOILERS-43: the row's reveal resolves `{ mission }` against the catalogue too */
    return layoutSpoilerView(scope, layout, {
        state,
        ctx: createEvaluationContext(catalogue, state),
        found: counted,
    });
}

/* SPOILERS-08: each slot drawn, a "?" or left out, by the level */
function slotSpoilerView(
    scope: SpoilerScope,
    catalogue: Catalogue,
    read: { state: GameState; ctx: EvaluationContext },
    slot: { id: string; status: CollectibleStatus },
): SpoilerView {
    const item = catalogue.items.find(i => i.id === slot.id);
    return scope.view(
        spoilerKey.item(slot.id),
        {
            found: foundOf(slot.status),
            safe: item?.revealWhen ? evaluate(item.revealWhen, read.state, read.ctx) : undefined,
            kind: 'find',
        },
        item ? [item.label] : [],
    );
}

export function UnseenSlot(props: { selected: boolean; onToggle: () => void }) {
    return (
        <button
            type="button"
            className={`mm-mask-slot is-unseen ${props.selected ? 'is-selected' : ''}`}
            role="listitem"
            aria-label="Not seen yet"
            aria-pressed={props.selected}
            onClick={props.onToggle}
        >
            <UnseenMark />
        </button>
    );
}

export interface SlotGridSpoilers {
    /** every slot that applies now, for the head's count (ITEMS-22) */
    slots: ReturnType<typeof layoutSlotViews>;
    /** the slots drawn, each as itself or a "?" */
    drawn: Array<ReturnType<typeof layoutSlotViews>[number] & { view: SpoilerView }>;
    /** some slots are left out: the grid ends in one "?" (level 1) */
    kept: boolean;
    /** the grid itself */
    view: SpoilerView;
}

/** A slot grid as the level draws it; found slots leave too when the player hides them. */
export function slotGridSpoilers(
    scope: SpoilerScope,
    p: {
        layout: SlotGridLayout;
        catalogue: Catalogue;
        state: GameState;
        ctx: EvaluationContext;
        hideFound: boolean;
    },
): SlotGridSpoilers {
    const { layout, catalogue, state } = p;
    /* an unread inventory or item, or a slot not known to apply now, is untracked, never missing */
    const slots = layoutSlotViews(layout, state, p.ctx);
    const views = slots.map(slot => ({
        ...slot,
        view: slotSpoilerView(scope, catalogue, { state, ctx: p.ctx }, slot),
    }));
    /* the head's count stays over every slot; only the drawn ones are filtered (ITEMS-22) */
    const drawn = views.filter(
        slot =>
            slot.view !== 'withheld' &&
            !(p.hideFound && layout.pick !== 'one' && slot.status === 'collected'),
    );
    return {
        slots,
        drawn,
        kept: views.some(slot => slot.view === 'withheld'),
        view: layoutSpoilerView(scope, layout, {
            state,
            ctx: p.ctx,
            found: slots.some(s => s.status === 'collected'),
        }),
    };
}

/** SPOILERS-08: level 1 draws what's found, and one "?" for the rest, with no total. */
export function MoreToFind() {
    return (
        <span className="mm-mask-slot is-blank is-more" role="listitem" aria-label="More to find">
            <UnseenMark />
        </span>
    );
}

/** SPOILERS-18: a card kept back is a "?" with its Reveal, no label or count. */
export function UnseenCounterCard({ id }: { id: string }) {
    return (
        <div className="sq-upgrade-card is-unseen">
            <UnseenMark />
            <RevealButton revealKey={spoilerKey.counter(id)} />
        </div>
    );
}
