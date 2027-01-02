import crypto from 'node:crypto';
import {
    objectiveStatuses,
    type GameState,
    type ObjectiveMeta,
    type ObjectiveStatus,
    type ServerWsMessage,
    type SessionEvent,
    type VariantShuffling,
} from '@mabelguide/sdk';
import type { PackCatalog } from './pack-views.js';
import { TickPace } from '../attach/tick-pace.js';

/** live-only state recomputes pack views (in the sandbox) at most this often */
const VIEWS_LIVE_MS = 500;

/** When views were last sent, and the pending send of the latest state. */
export interface ViewsSchedule {
    /** by the monotonic clock (`monotonicMs`); -Infinity before the first send */
    at: number;
    timer: NodeJS.Timeout | null;
    /** the rest after each time views were worked out (REPORTS-66), and the clock of them all */
    readonly pace: TickPace;
}

/** A schedule with nothing sent yet: the first change sends at once, however soon after the
 * daemon starts (the monotonic clock starts near 0). */
export const unsentViewsSchedule = (pace = new TickPace()): ViewsSchedule => ({
    at: -Infinity,
    timer: null,
    pace,
});

/** Where views are computed from and sent to; read at send time, since a deferred send must use
 * the packs and state current when it fires. */
export interface ViewsTarget {
    packs(): PackCatalog;
    /** The live state while `gameId` is still the active game, else null. */
    stateOf(gameId: string): GameState | null;
    broadcast(msg: ServerWsMessage): void;
}

/*
 * Views run in the plugin's sandbox, so they're recomputed at once only for a discrete change
 * (location, items, objectives, flags). Live changes (movement, health, timers) recompute
 * them at most every VIEWS_LIVE_MS, always finishing with the latest state. Neither comes within the
 * rest after the last ones (REPORTS-66): a discrete change then waits for its end and no longer.
 */
export function broadcastChangedViews(
    schedule: ViewsSchedule,
    target: ViewsTarget,
    change: { gameId: string; state: GameState; discrete: boolean },
): void {
    const { gameId, state, discrete } = change;
    const { pace } = schedule;
    const liveWait = discrete ? 0 : VIEWS_LIVE_MS - (pace.clock.now() - schedule.at);
    const wait = Math.max(liveWait, pace.restMs());
    if (wait <= 0) {
        sendChangedViews(schedule, target, gameId, state);
        return;
    }
    /* a live change's send may be due later than the end of the rest */
    if (discrete) dropPending(schedule);
    schedule.timer ??= setTimeout(() => {
        schedule.timer = null;
        const latest = target.stateOf(gameId);
        if (latest) sendChangedViews(schedule, target, gameId, latest);
    }, wait);
}

function dropPending(schedule: ViewsSchedule): void {
    if (schedule.timer) clearTimeout(schedule.timer);
    schedule.timer = null;
}

function sendChangedViews(
    schedule: ViewsSchedule,
    target: ViewsTarget,
    gameId: string,
    state: GameState,
): void {
    dropPending(schedule);
    schedule.at = schedule.pace.clock.now();
    const views = schedule.pace.run(() => target.packs().changedViewsMessage(gameId, state));
    if (views) target.broadcast(views);
}

/** The progress session events have been emitted for, as of the last committed sample. */
export interface CommittedProgress {
    /** undefined: not read since the game started, so the first read is the baseline */
    inventory: Set<string> | undefined;
    /** each objective's last known status (an unknown one keeps its last known, or none) */
    objectives: Record<string, ObjectiveStatus>;
    /** `<id>:complete` / `<id>:failed` for every objective its items or flags decide seen so
     * this session (announced, or so at the baseline): an item lost and found again doesn't
     * announce it twice */
    finished: Set<string>;
}

/** No progress yet: before the first game. */
export const noProgress = (): CommittedProgress => ({
    inventory: undefined,
    objectives: {},
    finished: new Set(),
});

/**
 * Memory reads can tear: discrete progress must match on 2 consecutive samples (H4) before it
 * counts. The variant too: it says whether items decide objectives, so a torn one fakes an event.
 */
export function discreteSignature(state: GameState): string {
    return JSON.stringify({
        variant: state.variant,
        inv: state.inventory,
        invUnread: state.inventoryUnread,
        obj: state.objectives,
        objProg: state.objectiveProgress,
        flags: state.flags,
        flagSets: state.flagSets,
    });
}

/**
 * `next` as far as it is confirmed (`confirmed`: two samples agree), else held at `prev`. On
 * entering a location its progress is the location's own, but its variant is the run's and seeds
 * the location's baseline, so only the variant is held: a torn one there would decide objectives
 * by items silently (or hide them) for the session. A real change of variant on entry (a save of
 * another variant loaded) is confirmed a sample later, and `SampleGate.settle` rebuilds the
 * baseline then. The first sample of a game has nothing to hold.
 */
export function confirmedSample(
    prev: GameState | null,
    next: GameState,
    confirmed: boolean,
): GameState {
    if (!prev || confirmed) return next;
    if (prev.locationId !== next.locationId) return { ...next, variant: prev.variant };
    return {
        ...next,
        variant: prev.variant,
        /* held together: one sample's inventory with another's unread list can contradict */
        inventory: prev.inventory,
        inventoryUnread: prev.inventoryUnread,
        objectives: prev.objectives,
        objectiveProgress: prev.objectiveProgress,
        flags: prev.flags,
        flagSets: prev.flagSets,
    };
}

/* a copy that later events can't change: an inventory left unread is shared, and grows */
const copyProgress = (p: CommittedProgress): CommittedProgress => ({
    inventory: p.inventory && new Set(p.inventory),
    objectives: { ...p.objectives },
    finished: new Set(p.finished),
});

/* An entry on a variant not yet confirmed: the progress before the first such entry, the variant
 * they were held at, and every held entry's sample in order. */
interface HeldEntry {
    before: CommittedProgress;
    variant: string | undefined;
    samples: GameState[];
}

/* The progress `before` would have come to by entering on `samples` under `rules` (the confirmed
 * variant's: progress reads the variant only through them). */
function replayEntries(
    before: CommittedProgress,
    samples: readonly GameState[],
    rules: ObjectiveRules,
): CommittedProgress {
    return samples.reduce(
        (acc, sample) => committedProgressOf(sample, acc, rules),
        copyProgress(before),
    );
}

/**
 * Confirms samples (H4) and keeps a location's baseline true to the run's variant. A baseline
 * taken on a held variant is replayed, from the progress before the first held entry through every
 * held entry's sample, once the variant is confirmed different: else a save of another variant
 * loaded at a new location is judged by the old one's rules, and an objective its items seed as
 * complete is never announced.
 */
export class SampleGate {
    private key = '';
    private count = 0;
    private variantHeld = false;
    private heldEntry: HeldEntry | null = null;

    /** `next` as far as it is confirmed (`confirmedSample`). */
    admit(prev: GameState | null, next: GameState): GameState {
        const key = discreteSignature(next);
        this.count = key === this.key ? this.count + 1 : 1;
        this.key = key;
        const sample = confirmedSample(prev, next, this.count >= 2);
        this.variantHeld = sample.variant !== next.variant;
        return sample;
    }

    /** The progress as of entering a location with the sample just admitted (`committedProgressOf`;
     * `previous`: none on a new game). */
    enter(
        sample: GameState,
        previous: CommittedProgress | undefined,
        rules: ObjectiveRules,
    ): CommittedProgress {
        const pending = previous && this.heldEntry;
        this.heldEntry = null;
        /* an unconfirmed entry joins a pending one even on the variant held there: it may be the
         * torn read, and only a confirmed variant decides whether to replay */
        if (previous && (this.variantHeld || (pending && this.count < 2))) {
            this.heldEntry = pending
                ? { ...pending, samples: [...pending.samples, sample] }
                : { before: copyProgress(previous), variant: sample.variant, samples: [sample] };
            return committedProgressOf(sample, previous, rules);
        }
        if (pending && pending.variant !== sample.variant)
            return replayEntries(pending.before, [...pending.samples, sample], rules);
        return committedProgressOf(sample, previous, rules);
    }

    /** Drops a held entry: a new game that starts on its title enters nothing to replay it into. */
    forgetEntry(): void {
        this.heldEntry = null;
    }

    /** `committed`, or the entry's baseline rebuilt if the variant held on entering the location is
     * now confirmed different, so what changed since the entry is still announced; `state` is the
     * sample just admitted. */
    settle(
        committed: CommittedProgress,
        state: GameState,
        rules: ObjectiveRules,
    ): CommittedProgress {
        if (!this.heldEntry || this.count < 2) return committed;
        const { before, variant, samples } = this.heldEntry;
        this.heldEntry = null;
        if (state.variant === variant) return committed;
        return replayEntries(before, samples, rules);
    }
}

/** What decides objectives beyond the state's own report: the manifest's items and flags. */
export interface ObjectiveRules {
    objectives: ReadonlyMap<string, ObjectiveMeta>;
    shuffling: VariantShuffling;
}

/** No manifest objectives: only what the state reports counts. */
export const STATE_ONLY: ObjectiveRules = { objectives: new Map(), shuffling: 'plain' };

/* the objectives whose status is known now */
function knownObjectives(state: GameState, rules: ObjectiveRules): Record<string, ObjectiveStatus> {
    const out: Record<string, ObjectiveStatus> = {};
    for (const [id, status] of Object.entries(
        objectiveStatuses(rules.objectives, state, rules.shuffling),
    )) {
        if (status !== 'unknown') out[id] = status;
    }
    return out;
}

/** The progress as of entering a location (`previous`: none on a new game). An inventory unread
 * there keeps `previous`'s, so reading it again doesn't announce every item held; objectives
 * likewise. */
export function committedProgressOf(
    state: GameState,
    previous: CommittedProgress | undefined,
    rules: ObjectiveRules,
): CommittedProgress {
    const known = knownObjectives(state, rules);
    const objectives = { ...previous?.objectives, ...known };
    const finished = new Set(previous?.finished);
    for (const [id, status] of Object.entries(known))
        if (isDerived(id, state) && (status === 'complete' || status === 'failed'))
            finished.add(`${id}:${status}`);
    return {
        inventory: state.inventory ? new Set(state.inventory) : previous?.inventory,
        objectives,
        finished,
    };
}

function emitItemsGained(
    committed: CommittedProgress,
    inventory: readonly string[],
    emitItem: (item: string) => void,
): void {
    if (!committed.inventory) {
        committed.inventory = new Set(inventory);
        return;
    }
    for (const item of inventory) {
        if (committed.inventory.has(item)) continue;
        committed.inventory.add(item);
        emitItem(item);
    }
}

/* An objective the game doesn't report itself: its items or flags decide it. The game's own ids
 * may be reused (Perfect Dark's are positions, obj_0 in every mission), so only these are
 * remembered across the session. */
const isDerived = (id: string, state: GameState) => !(id in state.objectives);

/* An objective now complete or failed that wasn't before. One its items decide is announced once
 * a session (an item lost and found again isn't news), and first known now (its items read
 * again) it is a baseline, as an inventory read again is. */
function finishedObjectives(
    committed: CommittedProgress,
    state: GameState,
    rules: ObjectiveRules,
): Array<[string, 'complete' | 'failed']> {
    const out: Array<[string, 'complete' | 'failed']> = [];
    for (const [objKey, status] of Object.entries(knownObjectives(state, rules))) {
        const before = committed.objectives[objKey];
        if (before === status) continue;
        committed.objectives[objKey] = status;
        if (status !== 'complete' && status !== 'failed') continue;
        if (!isDerived(objKey, state)) {
            out.push([objKey, status]);
            continue;
        }
        const key = `${objKey}:${status}`;
        if (committed.finished.has(key)) continue;
        committed.finished.add(key);
        if (before !== undefined) out.push([objKey, status]);
    }
    return out;
}

/** Session events for items gained and objectives finished since the last committed sample. */
export function emitDiscreteEvents(
    committed: CommittedProgress,
    sample: { gameId: string; state: GameState; now: number; rules: ObjectiveRules },
    emit: (event: SessionEvent) => void,
): void {
    const { gameId, state, now, rules } = sample;
    const event = (kind: SessionEvent['kind'], key: string) =>
        emit({ id: crypto.randomBytes(6).toString('hex'), timestamp: now, gameId, kind, key });
    /* an unread inventory gains nothing; items held before it went unread aren't re-announced */
    if (state.inventory)
        emitItemsGained(committed, state.inventory, item => event('item_gained', item));
    for (const [objKey, status] of finishedObjectives(committed, state, rules))
        event(status === 'complete' ? 'objective_completed' : 'objective_failed', objKey);
}
