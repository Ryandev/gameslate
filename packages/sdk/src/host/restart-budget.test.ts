import { describe, expect, it } from 'vitest';
import type { SwitchOff } from './quickjs-guest-core.js';
import {
    FAR_OVER_MS,
    FIRST_STALL_WAIT_MS,
    MAX_STALL_WAIT_MS,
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
});
