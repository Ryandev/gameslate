import crypto from 'node:crypto';
import {
    objectiveStatuses,
    type GameState,
    type ObjectiveMeta,
    type ObjectiveStatus,
    type ServerWsMessage,
    type SessionEvent,
    type VariantShuffling,
} from '@gameslate/sdk';
import type { PackCatalog } from './pack-views.js';

/** live-only state recomputes pack views (in the sandbox) at most this often */
const VIEWS_LIVE_MS = 500;

/** When views were last sent, and the pending send for live-only changes. */
export interface ViewsSchedule {
    at: number;
    timer: NodeJS.Timeout | null;
}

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
 * them at most every VIEWS_LIVE_MS, always finishing with the latest state.
 */
export function broadcastChangedViews(
    schedule: ViewsSchedule,
    target: ViewsTarget,
    change: { gameId: string; state: GameState; discrete: boolean },
): void {
    const { gameId, state, discrete } = change;
    const wait = VIEWS_LIVE_MS - (Date.now() - schedule.at);
    if (discrete || wait <= 0) {
        sendChangedViews(schedule, target, gameId, state);
        return;
    }
    schedule.timer ??= setTimeout(() => {
        schedule.timer = null;
        const latest = target.stateOf(gameId);
        if (latest) sendChangedViews(schedule, target, gameId, latest);
    }, wait);
}

function sendChangedViews(
    schedule: ViewsSchedule,
    target: ViewsTarget,
    gameId: string,
    state: GameState,
): void {
    if (schedule.timer) clearTimeout(schedule.timer);
    schedule.timer = null;
    schedule.at = Date.now();
    const views = target.packs().changedViewsMessage(gameId, state);
    if (views) target.broadcast(views);
}

/** The progress session events have been emitted for, as of the last committed sample. */
export interface CommittedProgress {
    /** undefined: not read since the game started, so the first read is the baseline */
    inventory: Set<string> | undefined;
    /** each objective's last known status (an unknown one keeps its last known, or none) */
    objectives: Record<string, ObjectiveStatus>;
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

/** The progress as of entering a location. An inventory unread there keeps `previous`'s (none on
 * a new game), so reading it again doesn't announce every item held; objectives likewise. */
export function committedProgressOf(
    state: GameState,
    previous?: CommittedProgress,
    rules: ObjectiveRules = STATE_ONLY,
): CommittedProgress {
    return {
        inventory: state.inventory ? new Set(state.inventory) : previous?.inventory,
        objectives: { ...previous?.objectives, ...knownObjectives(state, rules) },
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

/** Session events for items gained and objectives finished since the last committed sample. */
export function emitDiscreteEvents(
    committed: CommittedProgress,
    sample: { gameId: string; state: GameState; now: number; rules?: ObjectiveRules },
    emit: (event: SessionEvent) => void,
): void {
    const { gameId, state, now, rules = STATE_ONLY } = sample;
    /* an unread inventory gains nothing; items held before it went unread aren't re-announced */
    if (state.inventory) {
        emitItemsGained(committed, state.inventory, item =>
            emit({
                id: crypto.randomBytes(6).toString('hex'),
                timestamp: now,
                gameId,
                kind: 'item_gained',
                key: item,
            }),
        );
    }
    for (const [objKey, status] of Object.entries(knownObjectives(state, rules))) {
        const before = committed.objectives[objKey];
        if (before !== status) {
            committed.objectives[objKey] = status;
            /* one the state doesn't report, first known now (its items read again), is a
             * baseline, as an inventory read again is: not news */
            const news = before !== undefined || objKey in state.objectives;
            if (news && (status === 'complete' || status === 'failed')) {
                emit({
                    id: crypto.randomBytes(6).toString('hex'),
                    timestamp: now,
                    gameId,
                    kind: status === 'complete' ? 'objective_completed' : 'objective_failed',
                    key: objKey,
                });
            }
        }
    }
}
