import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CheckFailureKind } from './update-check.js';
import { NEVER_CHECKED, rememberingRecord, type UpdateState } from './update-state.js';
import {
    dailyPluginCheck,
    pluginCheckNow,
    schedulePluginUpdates,
    type UpdateTimerDeps,
} from './update-timers.js';

afterEach(() => vi.useRealTimers());

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function rig(
    opts: {
        checked?: number;
        failure?: CheckFailureKind | null;
        start?: UpdateState;
        on?: boolean;
        now?: () => number;
    } = {},
) {
    const calls: string[] = [];
    let saved: UpdateState = opts.start ?? NEVER_CHECKED;
    const writes: UpdateState[] = [];
    const deps: UpdateTimerDeps = {
        installer: {
            checkForUpdates: () => {
                calls.push('check');
                return Promise.resolve({
                    checked: opts.checked ?? 1,
                    failure: opts.failure ?? null,
                });
            },
            applyWaitingUpdates: () => (calls.push('apply'), Promise.resolve()),
        },
        checksOn: () => opts.on ?? true,
        record: {
            read: () => saved,
            write: state => {
                saved = state;
                writes.push(state);
            },
        },
        ...(opts.now ? { now: opts.now } : {}),
    };
    const checks = () => calls.filter(c => c === 'check').length;
    return { deps, calls, checks, writes, saved: () => saved };
}

describe('dailyPluginCheck', () => {
    it('PLUGINS-102: asks every plugin, index and link, on every build: no build is left out', async () => {
        const asked: unknown[][] = [];
        const r = rig();
        const installer = {
            ...r.deps.installer,
            checkForUpdates: (...args: unknown[]) => {
                asked.push(args);
                return Promise.resolve({ checked: 1, failure: null });
            },
        };
        await dailyPluginCheck({ ...r.deps, installer })();
        expect(asked).toEqual([[]]);
    });
});

describe('pluginCheckNow', () => {
    it('UPDATES-36: Check now asks once whatever the switch says and however fresh the last check is, and records it', async () => {
        const r = rig({
            on: false,
            start: { lastCheckAt: 1_000, lastSuccessAt: 1_000, lastFailure: null },
            now: () => 2_000,
        });
        await pluginCheckNow(r.deps)();
        expect(r.checks()).toBe(1);
        expect(r.saved()).toEqual({ lastCheckAt: 2_000, lastSuccessAt: 2_000, lastFailure: null });
        /* the daily one, same switch and same record, asks nothing */
        await dailyPluginCheck(r.deps)();
        expect(r.checks()).toBe(1);
    });
});

describe('schedulePluginUpdates', () => {
    it('PLUGINS-102: the packaged Windows build has the timers too', async () => {
        vi.useFakeTimers();
        const r = rig();
        const timers = schedulePluginUpdates(r.deps);
        expect(timers).toHaveLength(3);
        await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
        for (const t of timers) clearTimeout(t);
        expect(r.calls).toContain('check');
    });

    it('the daily check: checks a minute after the start and then once a day, not every hour', async () => {
        vi.useFakeTimers();
        const r = rig();
        const timers = schedulePluginUpdates(r.deps);
        expect(timers).toHaveLength(3);
        await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
        expect(r.checks()).toBe(1);
        /* a wait longer than the hour the old timer used, and shorter than the day */
        await vi.advanceTimersByTimeAsync(20 * HOUR_MS);
        expect(r.checks()).toBe(1);
        await vi.advanceTimersByTimeAsync(5 * HOUR_MS);
        expect(r.checks()).toBe(2);
        await vi.advanceTimersByTimeAsync(DAY_MS);
        expect(r.checks()).toBe(3);
        expect(r.calls.filter(c => c === 'apply').length).toBeGreaterThan(0);
        for (const t of timers) clearTimeout(t);
    });

    it('the daily check: the switch off stops the automatic checks, not the waiting updates', async () => {
        vi.useFakeTimers();
        const r = rig({ on: false });
        const timers = schedulePluginUpdates(r.deps);
        await vi.advanceTimersByTimeAsync(3 * DAY_MS);
        expect(r.checks()).toBe(0);
        expect(r.writes).toEqual([]);
        expect(r.calls.filter(c => c === 'apply').length).toBeGreaterThan(0);
        for (const t of timers) clearTimeout(t);
    });

    it('the daily check: a restart within a day of the last check does not ask again', async () => {
        vi.useFakeTimers({ now: 10 * DAY_MS });
        const fresh = { ...NEVER_CHECKED, lastCheckAt: 10 * DAY_MS - 3 * HOUR_MS };
        const r = rig({ start: fresh });
        const timers = schedulePluginUpdates(r.deps);
        await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
        expect(r.checks()).toBe(0);
        const old = rig({ start: { ...NEVER_CHECKED, lastCheckAt: 10 * DAY_MS - 25 * HOUR_MS } });
        const more = schedulePluginUpdates(old.deps);
        await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
        expect(old.checks()).toBe(1);
        for (const t of [...timers, ...more]) clearTimeout(t);
    });

    it('the daily check: a start 23 h 30 min after the last check is asked within the hour, not a day after the start', async () => {
        vi.useFakeTimers({ now: 10 * DAY_MS });
        const r = rig({
            start: { ...NEVER_CHECKED, lastCheckAt: 10 * DAY_MS - 23 * HOUR_MS - 30 * 60 * 1000 },
        });
        const timers = schedulePluginUpdates(r.deps);
        await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
        expect(r.checks()).toBe(0);
        await vi.advanceTimersByTimeAsync(HOUR_MS);
        expect(r.checks()).toBe(1);
        for (const t of timers) clearTimeout(t);
    });

    it('the daily check: a check time ahead of the clock is due, not fresh', async () => {
        vi.useFakeTimers({ now: 10 * DAY_MS });
        const r = rig({ start: { ...NEVER_CHECKED, lastCheckAt: 50 * DAY_MS } });
        const timers = schedulePluginUpdates(r.deps);
        await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
        expect(r.checks()).toBe(1);
        for (const t of timers) clearTimeout(t);
    });

    it('the daily check: saves when the last check ended and when one last succeeded', async () => {
        vi.useFakeTimers({ now: 5 * DAY_MS });
        const r = rig();
        const timers = schedulePluginUpdates(r.deps);
        await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
        /* no clock passed: the real default, stepped by the fake timers */
        const first = 5 * DAY_MS + 60 * 1000;
        expect(r.saved()).toEqual({ lastCheckAt: first, lastSuccessAt: first, lastFailure: null });
        for (const t of timers) clearTimeout(t);
    });

    it('the daily check: a failed check saves its kind and keeps the last success', async () => {
        vi.useFakeTimers();
        const earlier = { lastCheckAt: 1, lastSuccessAt: 1, lastFailure: null };
        const r = rig({
            failure: 'unreachable',
            start: earlier,
            now: () => 5_000_000_000,
        });
        const timers = schedulePluginUpdates(r.deps);
        await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
        expect(r.saved()).toEqual({
            lastCheckAt: 5_000_000_000,
            lastSuccessAt: 1,
            lastFailure: 'unreachable',
        });
        for (const t of timers) clearTimeout(t);
    });

    it('the daily check: a check that found no plugin to ask about records nothing', async () => {
        vi.useFakeTimers();
        const r = rig({ checked: 0 });
        const timers = schedulePluginUpdates(r.deps);
        await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
        expect(r.checks()).toBe(1);
        expect(r.writes).toEqual([]);
        for (const t of timers) clearTimeout(t);
    });
});

describe('a record the disk refuses', () => {
    it('UPDATES-36: a check whose record could not be written is not due again an hour later', async () => {
        let clock = 10 * DAY_MS;
        const r = rig({ now: () => clock });
        const refused: UpdateTimerDeps['record'] = {
            read: r.deps.record.read,
            write: () => {
                throw new Error('disk full');
            },
        };
        const daily = dailyPluginCheck({ ...r.deps, record: rememberingRecord(refused) });
        await expect(daily()).rejects.toThrow('disk full');
        clock += HOUR_MS;
        await daily();
        clock += HOUR_MS;
        await daily();
        expect(r.checks()).toBe(1);
        /* a day on, it is due again */
        clock += DAY_MS;
        await expect(daily()).rejects.toThrow('disk full');
        expect(r.checks()).toBe(2);
    });
});
