import { describe, expect, it } from 'vitest';
import {
    FIRST_STALL_WAIT_MS,
    MAX_STALL_WAIT_MS,
    RESTART_WINDOW_MS,
    RestartBudget,
} from './restart-budget.js';

const MINUTE = 60 * 1000;

/* a plugin that breaks its limit again as soon as it is restarted: when each restart came */
function restartsOf(kind: 'over-time' | 'over-memory', forMs: number): number[] {
    const budget = new RestartBudget();
    const at: number[] = [];
    for (let now = 0; now < forMs; now += 1000) {
        if (budget.waitMs(kind, now) > 0) continue;
        budget.spend(kind, now);
        at.push(now);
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

    it('REPORTS-55: a stall after a spell of good reads longer than its wait restarts at once', () => {
        const budget = new RestartBudget();
        for (const now of [0, 20 * MINUTE, 40 * MINUTE]) {
            expect(budget.waitMs('over-time', now)).toBe(0);
            budget.spend('over-time', now);
        }
        expect(budget.waitMs('over-time', 41 * MINUTE)).toBe(MINUTE);
    });

    it('REPORTS-55: any other limit is restarted 3 times an hour, and stalls do not use those up', () => {
        const budget = new RestartBudget();
        for (const now of [0, 1, 2]) {
            budget.spend('over-time', now);
            expect(budget.waitMs('over-read-budget', now)).toBe(0);
            budget.spend('over-memory', now);
        }
        for (const kind of ['over-memory', 'stack-overflow', 'over-read-budget'] as const)
            expect(budget.waitMs(kind, 3)).toBe(RESTART_WINDOW_MS - 3);
        expect(budget.waitMs('over-memory', RESTART_WINDOW_MS)).toBe(0);
        expect(restartsOf('over-memory', RESTART_WINDOW_MS)).toHaveLength(3);
    });
});
