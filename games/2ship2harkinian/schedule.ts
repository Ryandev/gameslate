import type { GameState } from '@gameslate/sdk';
import { readCounter } from '@gameslate/sdk';
import type {
    EvaluatedMmScheduleEntry,
    MmCyclePhase,
    MmScheduleEntry,
    MmTimingStatus,
} from './data/bombers.js';
import { MM_BOMBER_SCHEDULE } from './data/bombers.js';
import { MM_BOSS_REMAINS, MM_REGULAR_MASKS, MM_TRANSFORMATION_MASKS } from './data/masks.js';

export * from './data/bombers.js';
export * from './data/masks.js';
export * from './data/songs.js';

const MINUTES_PER_DAY = 1440;
const CYCLE_MINUTES = 3 * MINUTES_PER_DAY;
const PHASES: readonly MmCyclePhase[] = [
    'day_1',
    'night_1',
    'day_2',
    'night_2',
    'day_3',
    'night_3',
];
const NIGHT_OF: Record<1 | 2 | 3, MmCyclePhase> = { 1: 'night_1', 2: 'night_2', 3: 'night_3' };
const STATUS_RANK: Record<MmTimingStatus, number> = {
    active_now: 0,
    upcoming: 1,
    active_phase: 2,
    tonight: 3,
    other_day: 4,
    passed: 5,
};

function isPhase(value: string | undefined): value is MmCyclePhase {
    return PHASES.some(p => p === value);
}

export function formatTerminaClock(clockMinutes?: number): string | null {
    if (clockMinutes === undefined || !Number.isFinite(clockMinutes)) return null;
    const clamped =
        ((Math.floor(clockMinutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    const h24 = Math.floor(clamped / 60);
    const m = clamped % 60;
    const period = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function isMinuteInWindow(clockMin: number, startMin: number, endMin: number): boolean {
    if (startMin <= endMin) {
        return clockMin >= startMin && clockMin <= endMin;
    }
    return clockMin >= startMin || clockMin <= endMin;
}

/*
 * Minutes elapsed within the current half-day: day runs 6:00 AM → 6:00 PM, night runs
 * 6:00 PM → 6:00 AM across midnight.
 */
function toHalfDayOffset(clockMin: number, isNight: boolean): number {
    if (!isNight) {
        return Math.max(0, Math.min(719, clockMin - 360));
    }
    return clockMin >= 1080 ? clockMin - 1080 : clockMin + 360;
}

interface CycleClock {
    currentPhase: MmCyclePhase;
    currentDayNum: 1 | 2 | 3;
    isNightNow: boolean;
    /** undefined when the clock isn't streamed (old wrappers, menus). */
    clockMin: number | undefined;
}

function readCycleClock(state: GameState): CycleClock {
    const currentPhase = isPhase(state.difficulty) ? state.difficulty : 'day_1';
    const currentDayNum = currentPhase.endsWith('2') ? 2 : currentPhase.endsWith('3') ? 3 : 1;
    const raw = readCounter(state, 'clockMinutes');
    return {
        currentPhase,
        currentDayNum,
        isNightNow: currentPhase.startsWith('night_'),
        clockMin: raw !== undefined && Number.isFinite(raw) ? raw : undefined,
    };
}

function timingFor(ev: MmScheduleEntry, clock: CycleClock): MmTimingStatus {
    const { currentPhase, currentDayNum, isNightNow, clockMin } = clock;
    if (ev.phases.includes(currentPhase)) {
        if (clockMin === undefined) return 'active_phase';
        if (isMinuteInWindow(clockMin, ev.startMin, ev.endMin)) return 'active_now';
        const curOff = toHalfDayOffset(clockMin, isNightNow);
        const startOff = toHalfDayOffset(ev.startMin, isNightNow);
        return startOff > curOff ? 'upcoming' : 'passed';
    }
    if (!isNightNow && ev.phases.includes(NIGHT_OF[currentDayNum])) return 'tonight';
    return 'other_day';
}

function compareEntries(a: EvaluatedMmScheduleEntry, b: EvaluatedMmScheduleEntry): number {
    if (a.obtained !== b.obtained) return a.obtained ? 1 : -1;
    const rank = STATUS_RANK[a.timingStatus] - STATUS_RANK[b.timingStatus];
    if (rank !== 0) return rank;
    if (a.isHere !== b.isHere) return a.isHere ? -1 : 1;
    return 0;
}

export interface MmBomberScheduleView {
    currentPhase: MmCyclePhase;
    currentDayNum: 1 | 2 | 3;
    isNightNow: boolean;
    clockText: string | null;
    hoursUntilMoonfall: number;
    cycleProgressPct: number;
    regularMasksOwned: number;
    transformationMasksOwned: number;
    bossRemainsOwned: number;
    entries: EvaluatedMmScheduleEntry[];
}

export function evaluateMmBomberSchedule(state: GameState): MmBomberScheduleView {
    const clock = readCycleClock(state);
    const { currentDayNum, isNightNow, clockMin } = clock;
    const invSet = new Set(state.inventory);

    const halfDayElapsed = clockMin !== undefined ? toHalfDayOffset(clockMin, isNightNow) : 0;
    const elapsedTotalMin =
        (currentDayNum - 1) * MINUTES_PER_DAY + (isNightNow ? 720 : 0) + halfDayElapsed;
    const remainingMin = Math.max(0, CYCLE_MINUTES - elapsedTotalMin);

    const entries = MM_BOMBER_SCHEDULE.map(ev => ({
        ...ev,
        obtained: ev.completedByItems.some(id => invSet.has(id)),
        isHere: state.locationId === ev.locationId,
        timingStatus: timingFor(ev, clock),
    })).sort(compareEntries);

    return {
        currentPhase: clock.currentPhase,
        currentDayNum,
        isNightNow,
        clockText: formatTerminaClock(clockMin),
        hoursUntilMoonfall: Math.round((remainingMin / 60) * 10) / 10,
        cycleProgressPct: Math.min(
            100,
            Math.max(0, Math.round((elapsedTotalMin / CYCLE_MINUTES) * 100)),
        ),
        regularMasksOwned: MM_REGULAR_MASKS.filter(m => invSet.has(m)).length,
        transformationMasksOwned: MM_TRANSFORMATION_MASKS.filter(m => invSet.has(m)).length,
        bossRemainsOwned: MM_BOSS_REMAINS.filter(r => invSet.has(r.id)).length,
        entries,
    };
}
