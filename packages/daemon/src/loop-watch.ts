import { monotonicMs } from '@mabelguide/sources';

/*
 * The daemon serves every page, socket and /healthz from one event loop, so a timer's work that
 * runs for seconds stalls them all. On 2026-12-19 the process scan did, for seconds at a time,
 * and nothing said so: it was found by pausing the daemon in the inspector (f57f2d35).
 */

/** A check this much later than due means the loop was blocked: said in the log. */
export const LOOP_BLOCKED_MS = 500;
/** How often the loop is checked: a late check is a blocked loop. */
export const LOOP_CHECK_MS = 100;
/** Blocks less than this apart are one episode, said once, and again only for a block at least
 * LOOP_WORSE_FACTOR times the longest said: a scan back to back every 1.2 s is one line. */
export const LOOP_EPISODE_QUIET_MS = 10_000;
export const LOOP_WORSE_FACTOR = 2;
/** A gap this long may be the computer asleep, not a held loop: Windows' monotonic clock keeps
 * running through sleep, Linux's doesn't. */
export const LOOP_MAYBE_SLEPT_MS = 60_000;

/** The log line for a blocked loop, naming the periodic task that blocked it when one did. */
export function loopBlockedLine(blockedMs: number, task: { name: string; ms: number } | null) {
    const by =
        task === null
            ? 'no named task ran that long'
            : `${task.name} ran ${Math.round(task.ms)} ms`;
    const slept = blockedMs >= LOOP_MAYBE_SLEPT_MS ? ', or the computer slept' : '';
    return `Event loop blocked for ${Math.round(blockedMs)} ms (${by}${slept}): pages and /healthz waited`;
}

/**
 * Watches the daemon's own event loop: a check due every LOOP_CHECK_MS that comes
 * LOOP_BLOCKED_MS or more late is a blocked loop, logged once an episode (and again if it
 * gets much worse). Periodic tasks run
 * through `run`, so the line can name the one that held the loop.
 */
export class LoopWatch {
    private lastCheckAt: number;
    private longest: { name: string; ms: number } | null = null;
    private episodeUntil = -Infinity;
    /* the longest block said in this episode */
    private episodeSaidMs = 0;

    constructor(
        private readonly log: (line: string) => void,
        private readonly now: () => number = monotonicMs,
    ) {
        this.lastCheckAt = now();
    }

    /** Runs a periodic task under its name, timed, so a block it causes is named. */
    run<T>(name: string, task: () => T): T {
        const startedAt = this.now();
        try {
            return task();
        } finally {
            const ms = this.now() - startedAt;
            if (this.longest === null || ms > this.longest.ms) this.longest = { name, ms };
        }
    }

    /** One check, due LOOP_CHECK_MS after the last: how late it came is how long the loop was
     * blocked. */
    check(): void {
        const at = this.now();
        const blockedMs = at - this.lastCheckAt - LOOP_CHECK_MS;
        const longest = this.longest;
        this.lastCheckAt = at;
        this.longest = null;
        if (blockedMs < LOOP_BLOCKED_MS) return;
        const sameEpisode = at < this.episodeUntil;
        this.episodeUntil = at + LOOP_EPISODE_QUIET_MS;
        if (sameEpisode && blockedMs < this.episodeSaidMs * LOOP_WORSE_FACTOR) return;
        this.episodeSaidMs = blockedMs;
        /* a short task isn't what held the loop for longer than the threshold */
        const named = longest !== null && longest.ms >= LOOP_BLOCKED_MS ? longest : null;
        this.log(loopBlockedLine(blockedMs, named));
    }

    /** Checks the loop until stopped; the timer never keeps the daemon running. */
    start(): () => void {
        this.lastCheckAt = this.now();
        const timer = setInterval(() => this.check(), LOOP_CHECK_MS);
        timer.unref();
        return () => clearInterval(timer);
    }
}

/** The names the readers' periodic work runs under: a reader's look, and what it does after
 * awaiting a plugin's open (REPORTS-28), carry the same one. */
export const LOOP_TASK = {
    emulatorRead: 'emulator memory read',
    programRead: 'PC game memory read',
    netcmdRead: 'RetroArch memory read',
    processScan: 'process scan',
    pluginOpen: 'plugin open',
} as const;

/** The daemon's watch: its timers run their work through it, and `mabel daemon` starts it. */
export const daemonLoop = new LoopWatch(line => console.error(line));
