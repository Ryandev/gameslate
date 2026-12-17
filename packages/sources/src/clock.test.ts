import { afterEach, describe, expect, it, vi } from 'vitest';
import { deadlineIn, monotonicMs, wallClockMs } from './clock.js';

/* WSL steps the wall clock about 3.6 s every 36 s (2026-12-17): a deadline kept by Date.now ran
 * out early. Here the wall clock moves 10 s a reading and the monotonic one a millisecond. */
function wallClockStepping() {
    let wall = Date.now();
    const monotonic = { ms: 0 };
    vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
    vi.spyOn(performance, 'now').mockImplementation(() => ++monotonic.ms);
    return monotonic;
}

afterEach(() => vi.restoreAllMocks());

describe("the core's clocks", () => {
    it('measures durations on a clock the wall clock stepping does not move', () => {
        wallClockStepping();
        const start = monotonicMs();
        expect(monotonicMs() - start).toBeLessThan(10);
    });

    it('passes a deadline only once its time has passed on that clock', () => {
        const monotonic = wallClockStepping();
        const passed = deadlineIn(1000);
        expect(passed()).toBe(false);
        expect(passed()).toBe(false);
        monotonic.ms += 1000;
        expect(passed()).toBe(true);
    });

    it('gives a time of day by the wall clock', () => {
        const before = Date.now();
        vi.useFakeTimers({ now: before });
        try {
            expect(wallClockMs()).toBe(before);
        } finally {
            vi.useRealTimers();
        }
    });
});
