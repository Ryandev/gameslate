import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    LOOP_BLOCKED_MS,
    LOOP_CHECK_MS,
    LOOP_EPISODE_QUIET_MS,
    LOOP_MAYBE_SLEPT_MS,
    LoopWatch,
    loopBlockedLine,
} from './loop-watch.js';

/* An injected clock: what the watch saw is decided by the readings, never by the machine. */
function watchOnClock() {
    let clock = 0;
    const lines: string[] = [];
    const watch = new LoopWatch(
        line => lines.push(line),
        () => clock,
    );
    return {
        watch,
        lines,
        advance: (ms: number) => {
            clock += ms;
        },
        /* a check that came `lateMs` after it was due */
        checkLate: (lateMs: number) => {
            clock += LOOP_CHECK_MS + lateMs;
            watch.check();
        },
    };
}

/* on-time checks for a whole quiet spell: the episode before it is over */
function quietSpell(checkLate: (lateMs: number) => void) {
    for (let quiet = 0; quiet <= LOOP_EPISODE_QUIET_MS; quiet += LOOP_CHECK_MS) checkLate(0);
}

describe('LoopWatch', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('REPORTS-28: says how long the loop was held, naming the task that held it', () => {
        const { watch, lines, advance } = watchOnClock();
        watch.run('quick task', () => advance(5));
        watch.run('process scan', () => advance(2300));
        advance(LOOP_CHECK_MS);
        watch.check();
        expect(lines).toEqual([
            'Event loop blocked for 2305 ms (process scan ran 2300 ms): pages and /healthz waited',
        ]);
    });

    it('REPORTS-28: says nothing of a check late by less than the threshold', () => {
        const { lines, checkLate } = watchOnClock();
        checkLate(LOOP_BLOCKED_MS - 1);
        checkLate(0);
        expect(lines).toEqual([]);
        checkLate(LOOP_BLOCKED_MS);
        expect(lines).toEqual([loopBlockedLine(LOOP_BLOCKED_MS, null)]);
    });

    it('REPORTS-28: names no task when none ran past the threshold', () => {
        const { watch, lines, advance } = watchOnClock();
        watch.run('process scan', () => advance(LOOP_BLOCKED_MS - 1));
        advance(LOOP_CHECK_MS + 1500);
        watch.check();
        expect(lines).toEqual([
            'Event loop blocked for 1999 ms (no named task ran that long): pages and /healthz waited',
        ]);
    });

    it('REPORTS-28: names only a task that ran since the last check', () => {
        const { watch, lines, advance, checkLate } = watchOnClock();
        watch.run('process scan', () => advance(LOOP_BLOCKED_MS));
        advance(LOOP_CHECK_MS);
        watch.check();
        quietSpell(checkLate);
        /* a later block no task ran through: the old scan isn't blamed */
        checkLate(800);
        expect(lines).toEqual([
            loopBlockedLine(LOOP_BLOCKED_MS, { name: 'process scan', ms: LOOP_BLOCKED_MS }),
            loopBlockedLine(800, null),
        ]);
    });

    it('REPORTS-28: names a task that threw, and passes the throw on', () => {
        const { watch, lines, advance } = watchOnClock();
        expect(() =>
            watch.run('process scan', () => {
                advance(900);
                throw new Error('scan failed');
            }),
        ).toThrow('scan failed');
        advance(LOOP_CHECK_MS);
        watch.check();
        expect(lines).toEqual([loopBlockedLine(900, { name: 'process scan', ms: 900 })]);
    });

    it('REPORTS-28: says a run of blocks once, and a block after a quiet spell again', () => {
        const { lines, checkLate } = watchOnClock();
        /* back to back, as the process scan was: one episode */
        for (let i = 0; i < 20; i++) {
            checkLate(1500);
            checkLate(0);
        }
        expect(lines).toHaveLength(1);
        quietSpell(checkLate);
        checkLate(700);
        expect(lines).toEqual([loopBlockedLine(1500, null), loopBlockedLine(700, null)]);
    });

    it('REPORTS-28: says a block again within its episode once it is twice the longest said', () => {
        const { lines, checkLate } = watchOnClock();
        checkLate(600);
        checkLate(1100);
        checkLate(1200);
        checkLate(4000);
        checkLate(7000);
        expect(lines).toEqual([
            loopBlockedLine(600, null),
            loopBlockedLine(1200, null),
            loopBlockedLine(4000, null),
        ]);
    });

    it('REPORTS-28: says a gap long enough for the computer to have slept may be that', () => {
        const { lines, checkLate } = watchOnClock();
        checkLate(LOOP_MAYBE_SLEPT_MS - 1);
        quietSpell(checkLate);
        checkLate(LOOP_MAYBE_SLEPT_MS);
        expect(lines).toEqual([
            'Event loop blocked for 59999 ms (no named task ran that long): pages and /healthz waited',
            'Event loop blocked for 60000 ms (no named task ran that long, or the computer slept): pages and /healthz waited',
        ]);
    });

    it('REPORTS-28: its timer checks the loop until stopped', () => {
        vi.useFakeTimers();
        let clock = 0;
        const lines: string[] = [];
        const watch = new LoopWatch(
            line => lines.push(line),
            () => clock,
        );
        /* the daemon loads its plugins between making the watch and starting it */
        clock += 5000;
        const stop = watch.start();
        /* on time */
        clock += LOOP_CHECK_MS;
        vi.advanceTimersByTime(LOOP_CHECK_MS);
        expect(lines).toEqual([]);
        /* the loop held for 3 s before the next check could run */
        clock += 3000 + LOOP_CHECK_MS;
        vi.advanceTimersByTime(LOOP_CHECK_MS);
        expect(lines).toEqual([loopBlockedLine(3000, null)]);
        stop();
        clock += LOOP_EPISODE_QUIET_MS * 2;
        vi.advanceTimersByTime(LOOP_CHECK_MS);
        expect(lines).toHaveLength(1);
    });
});
