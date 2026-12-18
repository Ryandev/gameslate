import { afterEach, describe, expect, it, vi } from 'vitest';
import { schedulePluginUpdates } from './update-timers.js';

afterEach(() => vi.useRealTimers());

describe('schedulePluginUpdates', () => {
    it('UPDATES-17: re-reads plugins added by URL hourly, but never in the tester’s build', async () => {
        vi.useFakeTimers();
        const calls: string[] = [];
        const installer = {
            checkForUpdates: () => (calls.push('check'), Promise.resolve()),
            applyWaitingUpdates: () => (calls.push('apply'), Promise.resolve()),
        };
        expect(schedulePluginUpdates(installer, true)).toEqual([]);
        await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
        expect(calls).toEqual([]);

        const timers = schedulePluginUpdates(installer, false);
        expect(timers).toHaveLength(3);
        await vi.advanceTimersByTimeAsync(61 * 60 * 1000);
        expect(calls.filter(c => c === 'check')).toHaveLength(2);
        expect(calls.filter(c => c === 'apply').length).toBeGreaterThan(0);
        for (const t of timers) clearTimeout(t);
    });
});
