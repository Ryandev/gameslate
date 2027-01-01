import type {
    Catalogue,
    CatalogueCounter,
    CatalogueItem,
    CatalogueLayout,
    CounterRole,
    CounterRowCell,
    CatalogueMission,
    CollectibleEntry,
} from './catalogue/catalogue.js';
import type { ReferenceEntry } from './guide.js';
import type { Condition, ConditionResult, EvaluationContext } from './condition.js';
import { evaluate, readCounter } from './condition.js';
import type { ObjectiveView } from './logic.js';
import { getObjectiveStatus } from './logic.js';
import type { ObjectiveMeta } from './registry.js';
import type { GameState } from './types.js';
import { guard } from './guard.js';

/*
 * Evaluators the UI calls. They turn catalogue declarations + live state into display status,
 * so widgets never contain per-game or per-item logic.
 */

/** Context whose `{ mission }` conditions resolve against this catalogue (cycles → unknown). */
export function createEvaluationContext(catalogue: Catalogue, state: GameState): EvaluationContext {
    const byId = new Map(catalogue.missions.map(m => [m.id, m]));
    const cache = new Map<string, ConditionResult>();
    const inProgress = new Set<string>();
    const ctx: EvaluationContext = {
        shared: new Map<Condition, ConditionResult>(),
        missionStatus: (id: string): ConditionResult => {
            const cached = cache.get(id);
            if (cached) return cached;
            const mission = byId.get(id);
            if (!mission || inProgress.has(id)) return 'unknown';
            inProgress.add(id);
            const result = evaluate(mission.done, state, ctx);
            inProgress.delete(id);
            cache.set(id, result);
            return result;
        },
    };
    return ctx;
}

export type MissionStatus = 'done' | 'failed' | 'active' | 'unknown';

/**
 * Done wins over failed: what the player achieved stays on the list, even if a failed condition
 * also holds afterwards (a timer that runs out after the clear, a failed bit a retry doesn't
 * clear). So failed needs `done` definitely unmet, and Active needs `failed` definitely unmet:
 * either one unknown leaves the mission unknown, never a guessed Active.
 */
export function getMissionStatus(
    mission: CatalogueMission,
    state: GameState,
    ctx: EvaluationContext,
): MissionStatus {
    const done = evaluate(mission.done, state, ctx);
    if (done !== 'unmet') return done === 'met' ? 'done' : 'unknown';
    const failed = mission.failed ? evaluate(mission.failed, state, ctx) : 'unmet';
    if (failed === 'met') return 'failed';
    return failed === 'unmet' ? 'active' : 'unknown';
}

/** Missions shown now: availability or `when` unmet hides; unknown still shows (MISSIONS-41). */
export function isMissionAvailable(
    mission: CatalogueMission,
    state: GameState,
    ctx: EvaluationContext,
): boolean {
    return [mission.availableWhen, mission.when].every(
        c => !c || evaluate(c, state, ctx) !== 'unmet',
    );
}

export type MissionReach = 'reached' | 'ahead' | 'unknown';

/**
 * Whether the player has reached a mission, for hiding what's ahead against spoilers (the core's
 * MISSIONS-21). Done or failed is reached. An open mission is reached only on a sign the save
 * keeps: its availability holds, or it's started (progress above nought, a step done). The
 * player's place is no sign: it lasts only while there, so the mission would hide again on
 * leaving. With no sign declared, or none holding and one unread, it is unknown, never a guessed
 * "ahead".
 */
export function getMissionReach(
    mission: CatalogueMission,
    state: GameState,
    ctx: EvaluationContext,
): MissionReach {
    const status = getMissionStatus(mission, state, ctx);
    if (status === 'unknown') return 'unknown';
    if (status !== 'active') return 'reached';
    const signs = missionReachSigns(mission, state, ctx);
    if (signs.length === 0) return 'unknown';
    if (signs.includes('met')) return 'reached';
    return signs.includes('unknown') ? 'unknown' : 'ahead';
}

function missionReachSigns(
    mission: CatalogueMission,
    state: GameState,
    ctx: EvaluationContext,
): ConditionResult[] {
    const conditions = [
        ...(mission.availableWhen ? [mission.availableWhen] : []),
        ...(mission.progress ? [{ counter: mission.progress.counter, gte: 1 }] : []),
        ...(mission.steps ?? []).map(step => step.done),
    ];
    return conditions.map(c => evaluate(c, state, ctx));
}

export function getMissionProgress(
    mission: CatalogueMission,
    state: GameState,
): { current: number; target: number } | null {
    if (!mission.progress) return null;
    const current = readCounter(state, mission.progress.counter);
    return current === undefined ? null : { current, target: mission.progress.target };
}

export type Visibility = 'revealed' | 'hidden' | 'unknown';

export function getReferenceVisibility(
    entry: ReferenceEntry,
    state: GameState,
    ctx: EvaluationContext,
): Visibility {
    if (!entry.revealWhen) return 'revealed';
    const result = evaluate(entry.revealWhen, state, ctx);
    if (result === 'met') return 'revealed';
    return result === 'unmet' ? 'hidden' : 'unknown';
}

export type CollectibleStatus = 'collected' | 'missing' | 'untracked';

export function getCollectibleStatus(entry: CollectibleEntry, state: GameState): CollectibleStatus {
    if (!entry.collectedBy) return 'untracked';
    const result = evaluate(entry.collectedBy, state);
    if (result === 'met') return 'collected';
    return result === 'unmet' ? 'missing' : 'untracked';
}

/**
 * A checklist row's status, or null when the entry isn't in the list now: its `when` is unmet
 * (ITEMS-43). An unknown `when` is not tracked, never missing.
 */
export function collectibleRowStatus(
    entry: CollectibleEntry,
    state: GameState,
): CollectibleStatus | null {
    const belongs = entry.when ? evaluate(entry.when, state) : 'met';
    if (belongs === 'unmet') return null;
    return belongs === 'met' ? getCollectibleStatus(entry, state) : 'untracked';
}

export interface CounterView {
    value: number;
    text: string;
    max: number | null;
}

/**
 * A counter as it can be shown now: its view, `unread` when the state doesn't stream it (or the
 * max a percent needs), unknown rather than zero, or `malformed` when the pack streamed a value
 * its own format can't show (plugin state isn't schema-checked at the daemon, boundaries.ts).
 */
export type CounterReading =
    { kind: 'shown'; view: CounterView } | { kind: 'unread' } | ({ kind: 'malformed' } & PackFault);

/**
 * Why a counter's value is a pack's fault: `fault` says what's wrong with the value, for the
 * player under the counter's own label (ITEMS-46); `reason` is the fault after the counter's id,
 * for the pack's author on hover.
 */
export interface PackFault {
    fault: string;
    reason: string;
}

const packFault = (counter: CatalogueCounter, fault: string): PackFault => ({
    fault,
    reason: `${counter.id}: ${fault}`,
});

/* a `duration` or `playtime` counter: whole milliseconds, or the pack's fault */
function timeReading(counter: CatalogueCounter, value: number, max: number | null): CounterReading {
    const text = counter.format === 'playtime' ? formatPlaytime : formatDuration;
    return isDuration(value)
        ? { kind: 'shown', view: { value, text: text(value), max } }
        : { kind: 'malformed', ...packFault(counter, `${value} isn't whole milliseconds`) };
}

/* a counter's total: a number it declares, or the value another counter holds; null when neither */
function counterMax(counter: CatalogueCounter, state: GameState): number | null {
    if (typeof counter.max === 'number') return counter.max;
    if (!counter.max) return null;
    return readCounter(state, counter.max) ?? null;
}

export function readCounterView(counter: CatalogueCounter, state: GameState): CounterReading {
    const value = readCounter(state, counter.id);
    if (value === undefined) return { kind: 'unread' };
    const max = counterMax(counter, state);
    if (counter.format === 'duration' || counter.format === 'playtime')
        return timeReading(counter, value, max);
    if (counter.format === 'percent') {
        /* no max declared: the value is already a 0..1 share. A max of 0 is a real state (no
         * magic meter yet) with no share to show; a negative one no game has. */
        const of = counter.max === undefined ? 1 : max;
        if (of === null || of === 0) return { kind: 'unread' };
        if (!(of > 0))
            return {
                kind: 'malformed',
                ...packFault(counter, `a total of ${of} can't give a percent`),
            };
        return {
            kind: 'shown',
            view: {
                value,
                text: `${percentText((value / of) * 100, counter.decimals)}%`,
                max: of,
            },
        };
    }
    const mapped = counter.display?.[String(value)];
    const text = mapped ?? (max !== null ? `${value}/${max}` : String(value));
    return { kind: 'shown', view: { value, text, max } };
}

/* rounded to its digits: 200.59999 (2006 / 1000 in floating point) shows as 200.6 */
const percentText = (pct: number, decimals = 0) =>
    decimals === 0 ? String(Math.round(pct)) : pct.toFixed(decimals);

/** Counter value + display text; null when it can't be shown (`readCounterView` says why). */
export function getCounterView(counter: CatalogueCounter, state: GameState): CounterView | null {
    const reading = readCounterView(counter, state);
    return reading.kind === 'shown' ? reading.view : null;
}

const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1000;

/* a hacked clock below zero is the game's own value, shown signed (ITEMS-40) */
const isDuration = (ms: number) => Number.isInteger(ms);

/** Milliseconds as a race time: 83456 → 1'23"456, -1000 → -0'01"000; an hour or more reads in
 * hours without the milliseconds (ITEMS-78): 26_943_200 → 7h 29m 03s. */
export function formatDuration(signedMs: number): string {
    guard(Number.isInteger(signedMs), `${signedMs} isn't a duration in whole milliseconds`);
    const sign = signedMs < 0 ? '-' : '';
    const ms = Math.abs(signedMs);
    const minutes = Math.floor(ms / MS_PER_MINUTE);
    if (minutes >= 60) {
        const pad = (n: number) => String(n).padStart(2, '0');
        const secs = Math.floor((ms % MS_PER_MINUTE) / MS_PER_SECOND);
        return `${sign}${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m ${pad(secs)}s`;
    }
    const seconds = Math.floor((ms % MS_PER_MINUTE) / MS_PER_SECOND);
    return `${sign}${minutes}'${String(seconds).padStart(2, '0')}"${String(ms % MS_PER_SECOND).padStart(3, '0')}`;
}

/** Milliseconds as time played, without the milliseconds (ITEMS-99): 511_983 → 8m 31s, 42_000 →
 * 42s, 8_698_000 → 2h 24m 58s; the parts after the first are two digits, a time below zero keeps
 * its sign, and a part is cut, never rounded up. */
export function formatPlaytime(signedMs: number): string {
    guard(Number.isInteger(signedMs), `${signedMs} isn't a duration in whole milliseconds`);
    const sign = signedMs < 0 ? '-' : '';
    const totalSeconds = Math.floor(Math.abs(signedMs) / MS_PER_SECOND);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    if (hours > 0) return `${sign}${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
    if (minutes > 0) return `${sign}${minutes}m ${pad(seconds)}s`;
    return `${sign}${seconds}s`;
}

/** The counters a `counters` layout shows now: all of them, or with `hideMissing` those the state has. */
export function layoutCounterIds(
    layout: Extract<CatalogueLayout, { kind: 'counters' }>,
    state: GameState,
): string[] {
    if (!layout.hideMissing) return layout.counters;
    return layout.counters.filter(id => readCounter(state, id) !== undefined);
}

/**
 * A slot as drawn now. `status` is what its picture shows; `held` whether the slot is filled, for
 * the grid's count: a chain known to hold some stage is held though which stage isn't known.
 */
export type SlotView =
    | {
          /** the item drawn: the slot's own, or the chain stage that stands for it now */
          id: string;
          applies: 'yes';
          status: CollectibleStatus;
          held: ConditionResult;
      }
    /* whether the slot applies now isn't known, so it's drawn not tracked, outside the count */
    | { id: string; applies: 'unknown'; status: 'untracked'; held: 'unknown' };

const HELD_STATUS = { met: 'collected', unmet: 'missing', unknown: 'untracked' } as const;

/**
 * A chain's one slot: the latest stage held; the first, missing, when every stage is known not
 * held. Any stage that would decide it unknown (the inventory unread, or a later stage the decoder
 * doesn't read) leaves it not tracked, drawn as the latest stage known held, else the first: a
 * held bow may stand for an unread later stage. A stage known held fills the slot all the same.
 */
function chainSlotView(chain: readonly [string, ...string[]], state: GameState): SlotView {
    const results = chain.map(id => evaluate({ has: id }, state));
    const latest = results.lastIndexOf('met');
    const id = chain.find((_, i) => i === latest) ?? chain[0];
    const undecided = results.slice(latest + 1).includes('unknown');
    if (latest !== -1)
        return { id, applies: 'yes', status: undecided ? 'untracked' : 'collected', held: 'met' };
    const held = undecided ? 'unknown' : 'unmet';
    return { id, applies: 'yes', status: HELD_STATUS[held], held };
}

/**
 * The slots a `slotGrid` layout draws now, in order, each with its status: a slot whose `when` is
 * unmet is left out (a per-level item on another level); unknown stays, drawn not tracked: hiding
 * it would make an unread state look like "this level has no such item". A chain is one slot.
 */
export function layoutSlotViews(
    layout: Extract<CatalogueLayout, { kind: 'slotGrid' }>,
    state: GameState,
    ctx: EvaluationContext,
): SlotView[] {
    const held = (id: string): SlotView => {
        const result = evaluate({ has: id }, state);
        return { id, applies: 'yes', status: HELD_STATUS[result], held: result };
    };
    return layout.slots.flatMap((slot): SlotView[] => {
        if (typeof slot === 'string') return [held(slot)];
        if ('chain' in slot) return [chainSlotView(slot.chain, state)];
        const result = evaluate(slot.when, state, ctx);
        if (result === 'unmet') return [];
        return [
            result === 'met'
                ? held(slot.id)
                : { id: slot.id, applies: 'unknown', status: 'untracked', held: 'unknown' },
        ];
    });
}

/** How many of an item the player holds, when the pack counts it and the state has the count. */
export function findItemCount(item: CatalogueItem, state: GameState): number | undefined {
    return item.count === undefined ? undefined : readCounter(state, item.count);
}

/** A counter row cell as the Inventory panel shows it. */
export interface CounterRowView {
    label: string;
    value: string;
    muted: boolean;
    icon: string | undefined;
    /** the counter it shows, for a `count` cell (opens the collectible set it totals) */
    counter: string | undefined;
    /** why the pack's value can't be shown, when `value` says "Pack error": drawn as the Items
     * card draws it, in the error colour, its reason on hover (ITEMS-39) and its fault on a line
     * under it (ITEMS-46) */
    packError?: PackFault;
}

/* a percent or a time as its card draws it ("200.6%"), a count as two digits; undefined when its
 * card can't show it yet (a percent whose maximum isn't read) (ITEMS-38) */
function countText(
    counter: CatalogueCounter,
    state: GameState,
    value: number,
): { text: string; packError?: PackFault } | undefined {
    if (counter.format === undefined || counter.format === 'number')
        return { text: String(value).padStart(COUNT_DIGITS, '0') };
    const reading = readCounterView(counter, state);
    switch (reading.kind) {
        case 'shown':
            return { text: reading.view.text };
        case 'unread':
            return undefined;
        case 'malformed':
            /* the pack's fault, in the Items card's words */
            return {
                text: PACK_ERROR_TEXT,
                packError: { fault: reading.fault, reason: reading.reason },
            };
    }
}

const PACK_ERROR_TEXT = 'Pack error';

/* a bare dash reads as "not read": a known not-held says so */
const HELD_TEXT = { met: 'Yes', unmet: 'No' } as const;
const COUNT_DIGITS = 2;

function counterRowView(
    cell: CounterRowCell,
    catalogue: Catalogue,
    state: GameState,
): CounterRowView | null {
    switch (cell.kind) {
        case 'count': {
            const counter = catalogue.counters.find(c => c.id === cell.counter);
            guard(counter, `counter row: unknown counter "${cell.counter}"`);
            const value = readCounter(state, cell.counter);
            if (value === undefined) return null;
            const shown = countText(counter, state, value);
            if (shown === undefined) return null;
            return {
                label: cell.label ?? counter.label,
                value: shown.text,
                /* a pack's fault is never drawn as an empty count */
                muted: value === 0 && shown.packError === undefined,
                icon: counter.icon,
                counter: counter.id,
                ...(shown.packError === undefined ? {} : { packError: shown.packError }),
            };
        }
        case 'held': {
            const result = evaluate(cell.held, state);
            if (result === 'unknown') return null;
            return {
                label: cell.label,
                value: HELD_TEXT[result],
                muted: result === 'unmet',
                icon: cell.icon,
                counter: undefined,
            };
        }
    }
}

/** The pack's counter row as it stands now: cells whose value the state lacks are left out. */
export function counterRowViews(catalogue: Catalogue, state: GameState): CounterRowView[] {
    return (catalogue.counterRow ?? []).flatMap(cell => {
        const view = counterRowView(cell, catalogue, state);
        return view ? [view] : [];
    });
}

/** The pack's counter with this role and its value now, or undefined (no such counter, or unread). */
export function counterByRole(
    catalogue: Catalogue | undefined,
    state: GameState,
    role: CounterRole,
): (CounterView & { counter: CatalogueCounter; fraction: number | null }) | undefined {
    const counter = catalogue?.counters.find(c => c.role === role);
    const view = counter && getCounterView(counter, state);
    if (!counter || !view) return undefined;
    return { ...view, counter, fraction: view.max ? view.value / view.max : null };
}

/**
 * Whether item locations are randomised, so curated hints and item-based objective checks don't
 * hold. A declared variant says so itself. With no catalogue yet (the pack is loading) or a
 * variant it doesn't declare, it's `unknown`: withhold hints (no vanilla spoiler slips through),
 * but don't call an item-completed objective incomplete or tell the AI items are shuffled.
 */
export function variantShuffling(
    state: GameState,
    catalogue: Catalogue | undefined,
): VariantShuffling {
    if (state.variant === undefined) return 'plain';
    const declared = catalogue?.variants?.find(v => v.id === state.variant);
    if (!declared) return 'unknown';
    return declared.shuffled === true ? 'shuffled' : 'plain';
}

export type VariantShuffling = 'shuffled' | 'plain' | 'unknown';

/** An objective's status as far as the state says, for the run's `variantShuffling`: its items
 * and flags decide it only in a plain run (`getObjectiveStatus`). */
export function objectiveStatusUnder(
    objective: ObjectiveMeta,
    state: GameState | null | undefined,
    shuffling: VariantShuffling,
): ObjectiveView {
    return getObjectiveStatus(objective, state, shuffling !== 'plain');
}

/** The game's objectives as far as the state says: those it reports, and those the manifest's
 * items or flags decide. */
export function objectiveStatuses(
    objectives: ReadonlyMap<string, ObjectiveMeta>,
    state: GameState,
    shuffling: VariantShuffling,
): Record<string, ObjectiveView> {
    const out: Record<string, ObjectiveView> = { ...state.objectives };
    for (const o of objectives.values()) {
        if (o.completedByItems?.length || o.completedByFlags?.length || o.completedBy)
            out[o.id] = objectiveStatusUnder(o, state, shuffling);
    }
    return out;
}
