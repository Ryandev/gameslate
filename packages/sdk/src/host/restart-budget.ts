import { PluginFault, type SwitchOff } from './quickjs-guest-core.js';
import { SANDBOX_LIMITS } from './sandbox-limits.js';

/*
 * When a plugin switched off for breaking a sandbox limit may have a fresh runtime (REPORTS-55).
 *
 * The time budget is kept on a clock, not on the plugin's own CPU time, so a busy PC alone can
 * break it: a stall gets its first restart at once, and each further one within the hour waits
 * twice as long as the last, up to MAX_STALL_WAIT_MS, counted from the switch-off so a long stall
 * doesn't use up its own wait. A plugin that always stalls is then restarted at most 8 times in an
 * hour. Two minutes of good reading in a row (GOOD_READING_MS) start the waits over at the first one:
 * a plugin that reads that well between its stalls is restarted at most about 34 times. A busy PC doesn't make a plugin use too much memory, stack or game memory, nor hold a call
 * past FAR_OVER_MS: those are breaches, the plugin's own doing, and get MAX_BREACH_RESTARTS an hour.
 */
export const RESTART_WINDOW_MS = 60 * 60 * 1000;
export const FIRST_STALL_WAIT_MS = 30 * 1000;
export const MAX_STALL_WAIT_MS = 15 * 60 * 1000;
export const MAX_BREACH_RESTARTS = 3;
export const GOOD_READING_MS = 2 * 60 * 1000;
/** good reads further apart than this are not in a row: nothing was read in between (a game is asked
 * five times a second) */
export const READ_GAP_MS = 5 * 1000;
/** a call that ran longer (its budget is 250 ms) is a runaway, not a busy PC's overrun */
export const FAR_OVER_MS = 2000;

const isStall = (off: SwitchOff): boolean => off.kind === 'over-time' && off.ranMs <= FAR_OVER_MS;

/** What a plugin is switched off for once its restart's load failed, thrown as `e`. */
export const failedLoadOff = (e: unknown, startedAt: number, endedAt: number): SwitchOff => ({
    kind: e instanceof PluginFault ? e.kind : 'threw',
    at: endedAt,
    /* the time past the load's own, longer budget */
    ranMs: Math.max(0, endedAt - startedAt - SANDBOX_LIMITS.loadMs),
});

export class RestartBudget {
    private stalls: number[] = [];
    private breaches: number[] = [];
    /* the good reads in a row going now: when the first and the last came */
    private reading: { since: number; last: number } | null = null;

    /** The plugin gave a game's state at `now`. Long enough in a row, only its latest stall still
     * counts, so the next one waits FIRST_STALL_WAIT_MS and not up to MAX_STALL_WAIT_MS. */
    goodRead(now: number): void {
        const before = this.reading;
        const inRow = before !== null && now - before.last <= READ_GAP_MS;
        const since = inRow ? before.since : now;
        this.reading = { since, last: now };
        if (now - since >= GOOD_READING_MS) this.stalls = this.stalls.slice(-1);
    }

    /** A read failed or the plugin was switched off: the good reads start again from none. */
    badRead(): void {
        this.reading = null;
    }

    /** how long from `now` until a plugin switched off by `off` may restart; 0 when it may now */
    waitMs(off: SwitchOff, now: number): number {
        const recent = (times: number[]) => times.filter(at => now - at < RESTART_WINDOW_MS);
        this.stalls = recent(this.stalls);
        this.breaches = recent(this.breaches);
        const allowedAt = isStall(off) ? this.stallAllowedAt(off.at) : this.breachAllowedAt();
        return allowedAt === null ? 0 : Math.max(0, allowedAt - now);
    }

    /** counts a restart made at `now` */
    spend(off: SwitchOff, now: number): void {
        (isStall(off) ? this.stalls : this.breaches).push(now);
    }

    private stallAllowedAt(switchedOffAt: number): number | null {
        if (this.stalls.length === 0) return null;
        const doubled = FIRST_STALL_WAIT_MS * 2 ** (this.stalls.length - 1);
        return switchedOffAt + Math.min(doubled, MAX_STALL_WAIT_MS);
    }

    private breachAllowedAt(): number | null {
        const oldest = this.breaches.at(-MAX_BREACH_RESTARTS);
        return oldest === undefined ? null : oldest + RESTART_WINDOW_MS;
    }
}
