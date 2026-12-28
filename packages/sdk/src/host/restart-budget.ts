import type { PluginFaultKind } from '../problems.js';

/*
 * When a plugin switched off for breaking a sandbox limit may have a fresh runtime (REPORTS-55).
 *
 * The time budget is kept on a clock, not on the plugin's own CPU time, so a busy PC alone can
 * break it: a stall gets its first restart at once, and each further one within the hour waits
 * twice as long as the last, up to MAX_STALL_WAIT_MS. A plugin that always stalls is then run
 * at most 8 times in an hour. A busy PC can't make a plugin use too much memory, stack or game
 * memory: those are the plugin's own doing, and get MAX_BREACH_RESTARTS an hour.
 */
export const RESTART_WINDOW_MS = 60 * 60 * 1000;
export const FIRST_STALL_WAIT_MS = 30 * 1000;
export const MAX_STALL_WAIT_MS = 15 * 60 * 1000;
export const MAX_BREACH_RESTARTS = 3;

export class RestartBudget {
    private stalls: number[] = [];
    private breaches: number[] = [];

    /** how long from `now` until a plugin switched off for `kind` may restart; 0 when it may now */
    waitMs(kind: PluginFaultKind, now: number): number {
        const recent = (times: number[]) => times.filter(at => now - at < RESTART_WINDOW_MS);
        this.stalls = recent(this.stalls);
        this.breaches = recent(this.breaches);
        const allowedAt = kind === 'over-time' ? this.stallAllowedAt() : this.breachAllowedAt();
        return allowedAt === null ? 0 : Math.max(0, allowedAt - now);
    }

    /** counts a restart made at `now` */
    spend(kind: PluginFaultKind, now: number): void {
        (kind === 'over-time' ? this.stalls : this.breaches).push(now);
    }

    private stallAllowedAt(): number | null {
        const last = this.stalls.at(-1);
        if (last === undefined) return null;
        const doubled = FIRST_STALL_WAIT_MS * 2 ** (this.stalls.length - 1);
        return last + Math.min(doubled, MAX_STALL_WAIT_MS);
    }

    private breachAllowedAt(): number | null {
        const oldest = this.breaches.at(-MAX_BREACH_RESTARTS);
        return oldest === undefined ? null : oldest + RESTART_WINDOW_MS;
    }
}
