import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workedMs } from '@mabelguide/sdk/host';
import { monotonicMs } from '@mabelguide/sources';
import { runLaunchWrapper, WrappedGame } from './launch-wrapper.js';
import { runProcessAttach } from './run-process-attach.js';
import { runTicks, TickPace } from './tick-pace.js';

const EVERY_MS = 200;
const MINUTE_MS = 60_000;

/* timers on a fake clock, and a thread whose work holds them all up: what it works passes on both clocks */
function rig() {
    let spent = 0;
    const clock = { now: () => performance.now() + spent, worked: () => spent };
    const work = (ms: number): void => {
        spent += ms;
    };
    /* until `ms` have passed, each timer as it is due */
    const pass = async (ms: number) => {
        const end = clock.now() + ms;
        while (clock.now() < end) await vi.advanceTimersToNextTimerAsync();
    };
    return { clock, work, pass, pace: new TickPace(clock) };
}

describe('REPORTS-66: a reader leaves Mabel its share of the thread', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('REPORTS-66: a poll near its limit and its views, at every tick, hold the thread for half of a minute at most', async () => {
        const { clock, work, pass, pace } = rig();
        const stop = runTicks(
            () => {
                work(990);
                /* the views of what it read */
                work(240);
            },
            EVERY_MS,
            pace,
        );
        const before = clock.worked();
        await pass(MINUTE_MS);
        stop();
        const worked = clock.worked() - before;
        expect(worked).toBeGreaterThan(MINUTE_MS / 3);
        expect(worked).toBeLessThanOrEqual(MINUTE_MS / 2 + 990 + 240);
    });

    it('REPORTS-66: an ordinary one of 5 ms still comes every 200 ms', async () => {
        const { clock, work, pass, pace } = rig();
        const startedAt: number[] = [];
        const stop = runTicks(
            () => {
                startedAt.push(clock.now());
                work(5);
            },
            EVERY_MS,
            pace,
        );
        await pass(10 * EVERY_MS);
        stop();
        expect(startedAt).toHaveLength(10);
        const gaps = startedAt.slice(1).map((at, index) => at - (startedAt[index] ?? 0));
        expect(new Set(gaps.map(gap => Math.round(gap)))).toEqual(new Set([EVERY_MS]));
    });

    it('REPORTS-66: what a tick does after it waited counts too, as a session that starts once its plugin is open', async () => {
        const { work, pace } = rig();
        let open = () => {};
        const opened = new Promise<void>(resolve => (open = resolve));
        const tick = pace.run(async () => {
            work(10);
            await opened;
            work(700);
        });
        expect(pace.restMs()).toBe(10);
        open();
        await tick;
        expect(pace.restMs()).toBe(710);
    });

    it('REPORTS-66: one that throws rests as well, and the next still comes', async () => {
        const { work, pace } = rig();
        expect(() =>
            pace.run(() => {
                work(600);
                throw new Error('no');
            }),
        ).toThrow('no');
        expect(pace.restMs()).toBe(600);
        const fails = pace.run(async () => {
            await Promise.resolve();
            work(900);
            throw new Error('later');
        });
        await expect(fails).rejects.toThrow('later');
        expect(pace.restMs()).toBe(900);
    });
});

describe('REPORTS-66: on the real clocks, every timer that reads goes by it', () => {
    interface Tick {
        began: number;
        ended: number;
        worked: number;
    }
    /* a tick that really works for a while: how long isn't the test's matter, only that the rest is as long */
    const busy = (ticks: Tick[]) => () => {
        const [began, before] = [monotonicMs(), workedMs()];
        while (workedMs() - before < 300);
        ticks.push({ began, ended: monotonicMs(), worked: workedMs() - before });
    };
    /* how much longer than its work each tick but the last rested; a timer may come a millisecond early */
    const sparesOf = (ticks: readonly Tick[]) =>
        ticks.slice(1).map((tick, index) => {
            const last = ticks[index];
            return tick.began - (last?.ended ?? 0) - (last?.worked ?? 0);
        });
    const three = (ticks: Tick[]) => vi.waitFor(() => expect(ticks.length > 2).toBe(true), 60_000);

    it('REPORTS-66: the readers of an emulator and of a PC game', async () => {
        const ticks: Tick[] = [];
        const stop = runProcessAttach({ tick: busy(ticks), close: () => {} }, EVERY_MS, () => {});
        await three(ticks);
        stop();
        const spares = sparesOf(ticks);
        expect(spares.length).toBeGreaterThanOrEqual(2);
        expect(Math.min(...spares)).toBeGreaterThan(-2);
    });

    it.skipIf(process.platform === 'win32')('REPORTS-66: the launch wrapper', async () => {
        const ticks: Tick[] = [];
        const work = busy(ticks);
        const tick = vi.spyOn(WrappedGame.prototype, 'tick').mockImplementation(pid => {
            work();
            if (ticks.length === 3) process.kill(pid, 'SIGTERM');
            return Promise.resolve();
        });
        const problems = { attach: () => {}, relinked: () => {}, tellAgain: () => {} };
        await runLaunchWrapper(
            ['sleep', '120'],
            { kind: 'unix-socket', path: '/nonexistent/mabel-test.sock' },
            { plugins: [], problems } as never,
        );
        tick.mockRestore();
        const spares = sparesOf(ticks);
        expect(spares.length).toBeGreaterThanOrEqual(2);
        expect(Math.min(...spares)).toBeGreaterThan(-2);
    });

    /* the third timer is the command's own, which no test starts */
    it('REPORTS-66: and the command starts no timer of its own beside it', () => {
        const command = path.join(import.meta.dirname, '../cli/cli.ts');
        expect(fs.readFileSync(command, 'utf8')).not.toContain('setInterval(');
    });
});
