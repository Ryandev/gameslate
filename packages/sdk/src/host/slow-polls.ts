import { SANDBOX_LIMITS } from './sandbox-limits.js';

/* a slow poll is logged no more often than this */
const SAY_AGAIN_MS = 60_000;

/** Says in the log that a session's poll was slow, though within its time, so its plugin is found (REPORTS-65). */
export class SlowPolls {
    private saidAt = -Infinity;

    constructor(
        private readonly clock: { now: () => number; worked: () => number },
        private readonly say: (line: string) => void,
    ) {}

    timed<Result>(poll: () => Result): Result {
        const before = this.clock.worked();
        try {
            return poll();
        } finally {
            this.ended(this.clock.worked() - before);
        }
    }

    private ended(workMs: number): void {
        const now = this.clock.now();
        if (workMs <= SANDBOX_LIMITS.callMs || now - this.saidAt < SAY_AGAIN_MS) return;
        this.saidAt = now;
        this.say(`a slow poll: ${Math.round(workMs)} ms of work`);
    }
}
