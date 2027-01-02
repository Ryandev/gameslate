import { workedMs } from '@mabelguide/sdk/host';
import { monotonicMs } from '@mabelguide/sources';

/** The time that passes, and how long this thread has worked. */
export interface PaceClock {
    now: () => number;
    worked: () => number;
}
const REAL_CLOCK: PaceClock = { now: monotonicMs, worked: workedMs };

/**
 * A reader's share of its thread, and that of a wrapper's views (REPORTS-66): each tick is followed by a rest at least as long as the tick
 * worked, with all that it did (the poll, the views of what was read, a plugin's restart, a session's start). A
 * plugin near its limit at every poll so leaves Mabel half of the time.
 */
export class TickPace {
    private restsUntil = -Infinity;

    constructor(readonly clock: PaceClock = REAL_CLOCK) {}

    /** How long the rest still lasts: 0 once the next tick may come. */
    restMs(): number {
        return Math.max(0, this.restsUntil - this.clock.now());
    }

    run<Result>(tick: () => Result): Result {
        const before = this.clock.worked();
        const ended = () => {
            const rested = this.clock.now() + this.clock.worked() - before;
            this.restsUntil = Math.max(this.restsUntil, rested);
        };
        try {
            const result = tick();
            /* a tick that goes on by itself is counted again when it ends; its failure is its caller's */
            if (result instanceof Promise) result.then(ended, ended);
            return result;
        } finally {
            ended();
        }
    }
}

/** Runs `tick` every `intervalMs`, counted from its start, and never within its rest; returns the stop. */
export function runTicks(
    tick: () => unknown,
    intervalMs: number,
    pace = new TickPace(),
): () => void {
    let timer: NodeJS.Timeout | undefined;
    let nextAt = pace.clock.now() + intervalMs;
    const wait = () => {
        timer = setTimeout(due, Math.max(pace.restMs(), nextAt - pace.clock.now()));
    };
    const due = () => {
        /* a tick that went on by itself may have ended meanwhile, and its rest begun */
        if (pace.restMs() > 0) return wait();
        nextAt = pace.clock.now() + intervalMs;
        try {
            /* a tick's answer is its own: `run` has counted its work, and its failure is its caller's */
            void pace.run(tick);
        } finally {
            wait();
        }
    };
    wait();
    return () => clearTimeout(timer);
}
