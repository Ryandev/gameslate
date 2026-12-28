import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetRun, recordRun } from '../tools/remote-check-cancel.mjs';
import {
    BEAT_EVERY_MS,
    LEASE_TTL_MS,
    beatRun,
    leaseWatcher,
    withLease,
} from '../tools/remote-check-lease.mjs';
import { parseRunnerArgs, runnerLayout } from '../tools/remote-check-runner.mjs';
import { sendBeat, startBeats } from '../tools/remote-check-watch.mjs';

/* a laptop that vanished leaves nothing to cancel with: the lease ends its run (REMOTE-24 to 24) */

const RUN = '0123456789abcdef';
const folders: string[] = [];

afterEach(() => {
    for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function pc() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-lease-'));
    folders.push(root);
    const layout = runnerLayout(root);
    fs.mkdirSync(layout.pids, { recursive: true });
    fs.mkdirSync(layout.results, { recursive: true });
    return layout;
}

/** The lease last touched at `at` (ms), by the PC's clock. */
function touchedAt(layout: ReturnType<typeof pc>, at: number) {
    beatRun(layout, RUN);
    fs.utimesSync(layout.lease(RUN), at / 1000, at / 1000);
}

describe('the lease on the PC', () => {
    it('REMOTE-24: a lease whose file time has not changed for the ttl has lapsed, by the monotonic clock', () => {
        const layout = pc();
        touchedAt(layout, 1_000_000);
        let clock = 5;
        const lapsed = leaseWatcher(layout, RUN, { now: () => clock });
        expect(lapsed()).toBe(false);
        clock += LEASE_TTL_MS;
        expect(lapsed()).toBe(false);
        clock += 1;
        expect(lapsed()).toBe(true);
    });

    it('REMOTE-24: a beat, which changes the file time, renews it', () => {
        const layout = pc();
        touchedAt(layout, 1_000_000);
        let clock = 0;
        const lapsed = leaseWatcher(layout, RUN, { now: () => clock });
        expect(lapsed()).toBe(false);
        clock += LEASE_TTL_MS - 1_000;
        touchedAt(layout, 1_015_000);
        expect(lapsed()).toBe(false);
        clock += LEASE_TTL_MS - 1_000;
        expect(lapsed()).toBe(false);
        clock += 2_000;
        expect(lapsed()).toBe(true);
    });

    it('REMOTE-24: a file time far from the PC wall clock (a step) ends nothing by itself', () => {
        const layout = pc();
        touchedAt(layout, 1_000);
        const lapsed = leaseWatcher(layout, RUN, { now: () => 3 });
        expect(lapsed()).toBe(false);
        expect(lapsed()).toBe(false);
    });

    it('REMOTE-25: a lease never touched never lapses', () => {
        const layout = pc();
        expect(leaseWatcher(layout, RUN, { now: () => 9e15 })()).toBe(false);
    });

    it('REMOTE-25: a beat for a run with a result leaves no lease', () => {
        const layout = pc();
        fs.writeFileSync(layout.result(RUN), '{}');
        expect(beatRun(layout, RUN)).toEqual({ kind: 'finished' });
        expect(fs.existsSync(layout.lease(RUN))).toBe(false);
    });

    it('REMOTE-25: the run ending takes its lease with its record', () => {
        const layout = pc();
        recordRun(layout, { runId: RUN, pid: 100, procStart: '1' });
        beatRun(layout, RUN);
        forgetRun(layout, RUN);
        expect(fs.existsSync(layout.lease(RUN))).toBe(false);
    });

    it('REMOTE-25: gs-check beat takes one run id and nothing else', () => {
        expect(parseRunnerArgs(['beat', RUN])).toEqual({ kind: 'beat', runId: RUN });
        expect(typeof parseRunnerArgs(['beat', '../x'])).toBe('string');
        expect(typeof parseRunnerArgs(['beat'])).toBe('string');
    });

    it('REMOTE-24: a run whose lease lapsed counts as abandoned, and says why once', () => {
        const layout = pc();
        touchedAt(layout, 1_000_000);
        const said: string[] = [];
        let clock = 1_000_000;
        const abandoned = withLease(() => false, layout, RUN, {
            log: (line: string) => void said.push(line),
            now: () => clock,
        });
        expect(abandoned()).toBe(false);
        expect(abandoned.lapsed()).toBe(false);
        clock += LEASE_TTL_MS + 1;
        expect(abandoned()).toBe(true);
        expect(abandoned()).toBe(true);
        expect(abandoned.lapsed()).toBe(true);
        expect(said).toHaveLength(1);
        expect(said[0]).toMatch(/laptop/);
    });

    it('REMOTE-27: a closed connection is not a lapse, so the run is not recorded as lease-ended', () => {
        const layout = pc();
        touchedAt(layout, 1_000_000);
        const abandoned = withLease(() => true, layout, RUN, {
            log: () => undefined,
            now: () => 0,
        });
        expect(abandoned()).toBe(true);
        expect(abandoned.lapsed()).toBe(false);
    });

    it('REMOTE-28: with no clock passed in, a wall clock that steps past the ttl ends nothing', () => {
        const layout = pc();
        touchedAt(layout, 1_000_000);
        const wall = vi.spyOn(Date, 'now');
        try {
            let stepped = 0;
            wall.mockImplementation(() => (stepped += LEASE_TTL_MS * 10));
            const lapsed = leaseWatcher(layout, RUN);
            expect(lapsed()).toBe(false);
            expect(lapsed()).toBe(false);
            const abandoned = withLease(() => false, layout, RUN, { log: () => undefined });
            expect(abandoned()).toBe(false);
            expect(abandoned()).toBe(false);
            expect(abandoned.lapsed()).toBe(false);
        } finally {
            wall.mockRestore();
        }
    });

    it('REMOTE-24: a closed connection still abandons the run with a fresh lease', () => {
        const layout = pc();
        touchedAt(layout, 1_000_000);
        const abandoned = withLease(() => true, layout, RUN, {
            log: () => undefined,
            now: () => 1_000_000,
        });
        expect(abandoned()).toBe(true);
    });
});

describe('the watchdog beats', () => {
    function timers() {
        const ticks: Array<() => void> = [];
        let cleared = 0;
        return {
            ticks,
            cleared: () => cleared,
            setTimer: (fn: () => void, ms: number) => {
                expect(ms).toBe(BEAT_EVERY_MS);
                ticks.push(fn);
                return ticks.length;
            },
            clearTimer: () => void cleared++,
        };
    }

    it('REMOTE-26: beats at once, then on every tick, and stops when told', () => {
        const t = timers();
        let beats = 0;
        const stop = startBeats(() => void beats++, t);
        expect(beats).toBe(1);
        t.ticks[0]?.();
        t.ticks[0]?.();
        expect(beats).toBe(3);
        stop();
        expect(t.cleared()).toBe(1);
    });

    it('REMOTE-26: a beat still running is not stacked on by the next tick', () => {
        const t = timers();
        let beats = 0;
        let finish: () => void = () => undefined;
        startBeats(() => {
            beats++;
            return new Promise<void>(resolve => (finish = resolve));
        }, t);
        t.ticks[0]?.();
        expect(beats).toBe(1);
        finish();
    });

    it('REMOTE-26: a failing beat is only missed', async () => {
        const t = timers();
        let beats = 0;
        startBeats(() => {
            beats++;
            return Promise.reject(new Error('no link'));
        }, t);
        expect(beats).toBe(1);
        await new Promise(resolve => setImmediate(resolve));
        t.ticks[0]?.();
        expect(beats).toBe(2);
        await new Promise(resolve => setImmediate(resolve));
        t.ticks[0]?.();
        expect(beats).toBe(3);
    });

    it('REMOTE-26: sendBeat asks the PC for beat <run> over ssh, with a time limit', async () => {
        const calls: Array<{ cmd: string; args: string[]; timeout: unknown }> = [];
        const spawn = (cmd: string, args: string[], options: { timeout?: number }) => {
            calls.push({ cmd, args, timeout: options.timeout });
            return {
                on: (event: string, fn: (code: number) => void) => {
                    if (event === 'close') setImmediate(() => fn(0));
                },
            };
        };
        await sendBeat('me@pc', '/r/gs-check', RUN, spawn);
        expect(calls).toHaveLength(1);
        expect(calls[0]?.cmd).toBe('ssh');
        expect(calls[0]?.args.slice(-4)).toEqual(['me@pc', '/r/gs-check', 'beat', RUN]);
        expect(typeof calls[0]?.timeout).toBe('number');
    });
});
