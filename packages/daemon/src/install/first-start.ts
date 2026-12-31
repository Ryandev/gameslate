import createDebug from 'debug';
import { monotonicMs } from '@mabelguide/sources';
import type { PluginInstaller } from './installer.js';
import { NOT_INSTALLED, type WantedOutcome } from './wanted-install.js';

/*
 * The daemon's first-start install (PLUGINS-06, 25, 64, 65): read the installer's choice, then try
 * each wanted plugin one at a time. A start never fails on it. A network failure is tried again
 * after 15 s, 1, 5 and 15 minutes and 1 hour, counted on the monotonic clock, and then no more
 * until the next start; "Try again" tries at once and starts the waits over. Once stopped (the
 * daemon is stopping) nothing new is tried and no timer is set.
 */

const log = createDebug('mabel:install');

/** The waits before each retry: five, then no more. */
export const RETRY_WAITS_MS: readonly number[] = [
    15_000,
    60_000,
    5 * 60_000,
    15 * 60_000,
    60 * 60_000,
];

/** The time and a timer: the monotonic clock, and a way to be called after `ms` of it. */
export interface RetryClock {
    now(): number;
    /** calls `fn` after `ms`; the returned function cancels it */
    after(ms: number, fn: () => void): () => void;
}

export const REAL_CLOCK: RetryClock = {
    now: monotonicMs,
    after: (ms, fn) => {
        const timer = setTimeout(fn, ms);
        timer.unref();
        return () => clearTimeout(timer);
    },
};

/** What a try came to: an outcome, or why nothing was tried. */
export type TryAgainResult =
    WantedOutcome | { kind: 'not-wanted'; reason: string } | { kind: 'busy' } | { kind: 'stopped' };

type Installer = Pick<PluginInstaller, 'adoptChoice' | 'installWanted' | 'wanted'>;

export class FirstStartInstall {
    /** retries used by each plugin since its waits began */
    private readonly retries = new Map<string, number>();
    /** when each plugin waiting to be tried again is due, on the monotonic clock */
    private readonly due = new Map<string, number>();
    private readonly running = new Set<string>();
    private cancelTimer: (() => void) | null = null;
    private stopped = false;

    constructor(
        private readonly installer: Installer,
        private readonly file: string,
        private readonly clock: RetryClock = REAL_CLOCK,
    ) {}

    /** Reads the choice and tries every wanted plugin. It never throws: a failure is kept at the
     * plugin (PLUGINS-64). */
    async start(afterChoice: () => void = () => {}): Promise<void> {
        try {
            await this.installer.adoptChoice(this.file);
        } catch (e) {
            /* Recovered: the install state can't take the choice (damaged: it says so itself), so
             * nothing is wanted this start and Mabel starts as it is */
            log(
                'the installer choice was not read: %s',
                e instanceof Error ? e.message : String(e),
            );
            afterChoice();
            return;
        }
        afterChoice();
        for (const id of Object.keys(this.installer.wanted())) {
            if (this.stopped) return;
            /* its outcome is kept at the plugin and planned for by `attempt` itself */
            void (await this.attempt(id));
        }
    }

    /** "Try again" (PLUGINS-65, 66): at once, with the waits started over. */
    async tryAgain(id: string): Promise<TryAgainResult> {
        if (!Object.hasOwn(this.installer.wanted(), id)) {
            return { kind: 'not-wanted', reason: `${id} isn't waiting to be installed` };
        }
        if (this.stopped) return { kind: 'stopped' };
        if (this.running.has(id)) return { kind: 'busy' };
        this.retries.delete(id);
        this.due.delete(id);
        return this.attempt(id, true);
    }

    /** Stops the waiting timer and every try not yet begun (the daemon is stopping). */
    stop(): void {
        this.stopped = true;
        this.cancelTimer?.();
        this.cancelTimer = null;
    }

    private async attempt(id: string, again = false): Promise<TryAgainResult> {
        if (this.stopped) return { kind: 'stopped' };
        if (this.running.has(id)) return { kind: 'busy' };
        this.running.add(id);
        /* no longer due once it begins: queued behind another download it would stay due in the
         * past, and the timer would be armed for 0 ms over and over */
        this.due.delete(id);
        try {
            const outcome = await this.installer
                .installWanted(id, again)
                .catch((e: unknown): WantedOutcome => {
                    /* Reported: the outcome says "failed" in fixed words, kept at the plugin; the
                     * detail is in the debug log only (it may hold a plugin's own text) */
                    log('%s: the try threw: %s', id, e instanceof Error ? e.message : String(e));
                    return { kind: 'failed', reason: NOT_INSTALLED };
                });
            this.plan(id, outcome);
            return outcome;
        } finally {
            this.running.delete(id);
        }
    }

    /* only a network failure is tried again by itself, and only five times */
    private plan(id: string, outcome: WantedOutcome): void {
        if (this.stopped) return;
        const used = this.retries.get(id) ?? 0;
        const wait = outcome.kind === 'network' ? RETRY_WAITS_MS[used] : undefined;
        if (wait === undefined) {
            this.due.delete(id);
        } else {
            this.retries.set(id, used + 1);
            this.due.set(id, this.clock.now() + wait);
        }
        this.arm();
    }

    private arm(): void {
        this.cancelTimer?.();
        this.cancelTimer = null;
        if (this.stopped) return;
        const next = Math.min(...this.due.values());
        if (!Number.isFinite(next)) return;
        this.cancelTimer = this.clock.after(Math.max(0, next - this.clock.now()), () => {
            /* `runDue` settles each failure itself, so nothing is left to reject */
            void this.runDue();
        });
    }

    private async runDue(): Promise<void> {
        const ready = [...this.due].filter(([, at]) => at <= this.clock.now()).map(([id]) => id);
        for (const id of ready) {
            if (this.stopped) return;
            /* a "Try again" meanwhile may have started this one's waits over: only a due one goes */
            const at = this.due.get(id);
            if (at === undefined || at > this.clock.now()) continue;
            /* as in `start`: `attempt` keeps and plans for the outcome */
            void (await this.attempt(id));
        }
        this.arm();
    }
}
