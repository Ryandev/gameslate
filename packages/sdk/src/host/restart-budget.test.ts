import { describe, expect, it } from 'vitest';
import type { SwitchOff } from './quickjs-guest-core.js';
import {
    FAR_OVER_MS,
    FIRST_STALL_WAIT_MS,
    GOOD_READING_MS,
    MAX_STALL_WAIT_MS,
    READ_GAP_MS,
    RESTART_WINDOW_MS,
    RestartBudget,
} from './restart-budget.js';

const MINUTE = 60 * 1000;
const off = (kind: SwitchOff['kind'], at: number, ranMs = 600): SwitchOff => ({ kind, at, ranMs });

/* a plugin that breaks its limit again as soon as it is restarted: when each restart came */
function restartsOf(kind: SwitchOff['kind'], forMs: number, ranMs?: number): number[] {
    const budget = new RestartBudget();
    const at: number[] = [];
    let broke = off(kind, 0, ranMs);
    for (let now = 0; now < forMs; now += 1000) {
        if (budget.waitMs(broke, now) > 0) continue;
        budget.spend(broke, now);
        at.push(now);
        broke = off(kind, now, ranMs);
    }
    return at;
}

describe('RestartBudget', () => {
    it('REPORTS-55: a stall restarts at once, then waits 30 s, doubling to 15 minutes', () => {
        const at = restartsOf('over-time', RESTART_WINDOW_MS);
        const gaps = at.slice(1).map((t, i) => t - (at[i] ?? 0));
        expect(at[0]).toBe(0);
        expect(gaps).toEqual([0.5, 1, 2, 4, 8, 15, 15].map(m => m * MINUTE));
        expect(gaps[0]).toBe(FIRST_STALL_WAIT_MS);
    });

    it('REPORTS-55: a plugin that always stalls is restarted at most 8 times in any hour, and never waits over 15 minutes', () => {
        const at = restartsOf('over-time', 24 * RESTART_WINDOW_MS);
        for (const from of at)
            expect(
                at.filter(t => t >= from && t < from + RESTART_WINDOW_MS).length,
            ).toBeLessThanOrEqual(8);
        for (const [i, t] of at.slice(1).entries())
            expect(t - (at[i] ?? 0)).toBeLessThanOrEqual(MAX_STALL_WAIT_MS);
    });

    it('REPORTS-55: the wait counts from the switch-off, not from the last restart', () => {
        const budget = new RestartBudget();
        budget.spend(off('over-time', 0), 0);
        const later = off('over-time', 20 * MINUTE);
        expect(budget.waitMs(later, 20 * MINUTE)).toBe(FIRST_STALL_WAIT_MS);
        expect(budget.waitMs(later, 20 * MINUTE + FIRST_STALL_WAIT_MS)).toBe(0);
        /* an hour without one is a first stall again */
        const next = off('over-time', RESTART_WINDOW_MS);
        expect(budget.waitMs(next, RESTART_WINDOW_MS)).toBe(0);
    });

    it('REPORTS-55: any other limit is restarted 3 times an hour, and stalls do not use those up', () => {
        const budget = new RestartBudget();
        for (const now of [0, 1, 2]) {
            budget.spend(off('over-time', now), now);
            expect(budget.waitMs(off('over-read-budget', now), now)).toBe(0);
            budget.spend(off('over-memory', now), now);
        }
        for (const kind of ['over-memory', 'stack-overflow', 'over-read-budget'] as const)
            expect(budget.waitMs(off(kind, 3), 3)).toBe(RESTART_WINDOW_MS - 3);
        expect(budget.waitMs(off('over-memory', 3), RESTART_WINDOW_MS)).toBe(0);
        expect(restartsOf('over-memory', RESTART_WINDOW_MS)).toHaveLength(3);
    });

    it.each([
        [250, 8],
        [600, 8],
        [FAR_OVER_MS, 8],
        [FAR_OVER_MS + 1, 3],
    ])('REPORTS-55: a call that ran %i ms gets %i restarts in the hour', (ranMs, restarts) => {
        expect(restartsOf('over-time', RESTART_WINDOW_MS, ranMs)).toHaveLength(restarts);
    });

    /* five reads a second, good, from `from` for `forMs`: when the last came */
    const readWell = (budget: RestartBudget, from: number, forMs: number): number => {
        for (let now = from; now <= from + forMs; now += 200) budget.goodRead(now);
        return from + forMs;
    };
    /* a plugin four stalls into an hour, whose next wait is 4 minutes, restarted at 0 */
    const stalledBefore = (): RestartBudget => {
        const budget = new RestartBudget();
        for (const _stall of [1, 2, 3, 4]) budget.spend(off('over-time', 0), 0);
        expect(budget.waitMs(off('over-time', 0), 0)).toBe(4 * MINUTE);
        return budget;
    };
    const waitAfter = (budget: RestartBudget, at: number): number =>
        budget.waitMs(off('over-time', at), at);

    it('REPORTS-55: two minutes of good reading in a row start the waits over at 30 s; a moment less changes nothing', () => {
        const enough = stalledBefore();
        expect(waitAfter(enough, readWell(enough, 0, GOOD_READING_MS))).toBe(FIRST_STALL_WAIT_MS);
        const short = stalledBefore();
        expect(waitAfter(short, readWell(short, 0, GOOD_READING_MS - 200))).toBe(4 * MINUTE);
    });

    it('REPORTS-55: good reads with a failed one among them, or with a gap where nothing was read, are not in a row', () => {
        const failed = stalledBefore();
        readWell(failed, 0, GOOD_READING_MS - 200);
        failed.badRead();
        expect(waitAfter(failed, readWell(failed, GOOD_READING_MS, MINUTE))).toBe(4 * MINUTE);
        const gap = stalledBefore();
        readWell(gap, 0, MINUTE);
        expect(waitAfter(gap, readWell(gap, MINUTE + READ_GAP_MS + 1, MINUTE))).toBe(4 * MINUTE);
        const two = stalledBefore();
        two.goodRead(0);
        two.goodRead(GOOD_READING_MS);
        expect(waitAfter(two, GOOD_READING_MS)).toBe(4 * MINUTE);
    });

    it('REPORTS-55: good reading gives no other limit a restart', () => {
        const budget = new RestartBudget();
        for (const _breach of [1, 2, 3]) budget.spend(off('over-memory', 0), 0);
        const at = readWell(budget, 0, GOOD_READING_MS);
        expect(budget.waitMs(off('over-memory', at), at)).toBe(RESTART_WINDOW_MS - at);
    });

    /* stalls after each of `goodFor` of good reading, over and over: how many restarts in any hour */
    const mostInAnHour = (goodFor: readonly number[]): number => {
        const budget = new RestartBudget();
        const at: number[] = [];
        for (let now = 0, stall = 0; now < 6 * RESTART_WINDOW_MS; stall++) {
            budget.badRead();
            const broke = off('over-time', now);
            now += budget.waitMs(broke, now);
            budget.spend(broke, now);
            at.push(now);
            now = readWell(budget, now, goodFor[stall % goodFor.length] ?? 0) + 200;
        }
        return Math.max(
            ...at.map(
                from => at.filter(time => time >= from && time < from + RESTART_WINDOW_MS).length,
            ),
        );
    };

    it('REPORTS-55: a plugin that stalls every few reads never gets its waits back: 8 restarts an hour', () => {
        for (const good of [0, 1000, MINUTE, GOOD_READING_MS - 200])
            expect(mostInAnHour([good]), `${good} ms of good reading`).toBeLessThanOrEqual(8);
    });

    it('REPORTS-55: whatever stalls come between two good minutes and the next, at most 35 restarts in any hour', () => {
        const counts = [1, 2, 3, 4, 5, 6].map(stalls =>
            mostInAnHour([GOOD_READING_MS, ...Array.from({ length: stalls - 1 }, () => 0)]),
        );
        expect(Math.max(...counts)).toBeLessThanOrEqual(35);
        expect(Math.max(...counts)).toBeGreaterThan(30);
    });
});
