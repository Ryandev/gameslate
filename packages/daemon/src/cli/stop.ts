import { PRODUCT_NAME } from '../brand.js';
import { monotonicMs } from '@mabelguide/sources';

/*
 * The one way Mabel stops (docs/specs/steam-entry.md, STEAMENTRY-10, 29, 30): the tray, the updater,
 * the signals and Settings' Restart all ask here, so it stops once, and a Quit or an uninstall wins
 * over a restart whichever came first.
 */

/** The exit status that asks for another start: Mabel.cmd starts again on exactly this, the systemd
 * unit on any failure but 98. */
export const RESTART_STATUS = 75;

/** A restart this soon after the start is refused: pressed again and again it would use up the
 * starts systemd allows, and Mabel would stay down. */
export const RESTART_AFTER_MS = 30_000;
/** What asked is answered first. */
export const ANSWER_FIRST_MS = 500;
/** How long closing everything may take; the process then ends with what isn't closed. */
export const STOP_LIMIT_MS = 10_000;
/** How long a look at the disk is given to end, where a killed Mabel isn't started again. */
export const LOOK_WAIT_MS = 2_000;
const LOOK_POLL_MS = 100;
/** An update's restart that can't be now is tried again after this. */
export const UPDATE_RETRY_MS = 1_000;

export type RestartRefusal =
    'not-offered' | 'stopping' | 'uninstalling' | 'too-soon' | 'update-trial' | 'disk-look';

/** Each refusal as the page and the tray say it. */
export const RESTART_REFUSALS: Readonly<Record<RestartRefusal, string>> = {
    'not-offered': `Nothing on this PC would start ${PRODUCT_NAME} again, so it runs on.`,
    stopping: `${PRODUCT_NAME} is already stopping.`,
    uninstalling: `${PRODUCT_NAME} is being uninstalled.`,
    'too-soon': `${PRODUCT_NAME} has only just started. Try again in half a minute.`,
    'update-trial': `${PRODUCT_NAME} is finishing an update. Try again in a minute.`,
    'disk-look': `${PRODUCT_NAME} is waiting for a drive to answer. Try again in a minute.`,
};

export interface StopDeps {
    /** whether something starts this Mabel again on RESTART_STATUS (`OsDesktop.startsAgain`) */
    offered: boolean;
    /** whether that holds when the process is killed too (`OsDesktop.startsAgainWhenKilled`) */
    evenKilled: boolean;
    uninstall: { holding(): boolean; stoppingWith(code: number): number };
    /** whether an update's first start isn't confirmed yet: the launcher takes any end for a build
     * that didn't start, and puts the one before it back (UPDATES-21) */
    onTrial: () => boolean;
    looks: { held(): boolean };
    /** closes everything: the tray, the timers, the readers, the server */
    close: () => Promise<void>;
    /** ends the process, its status asked at the last moment (end-process.ts) */
    end: (status: () => number) => Promise<void>;
    log: (line: string) => void;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
}

/** What the page's routes ask, from before the server listens: a page that reconnects at once must
 * find the row, though Mabel has more to start before it can stop. */
export function restartControl(offered: boolean, stop: () => MabelStop | null) {
    return {
        offered,
        restart: (): Promise<RestartRefusal | null> =>
            stop()?.restart() ?? Promise.resolve(offered ? 'too-soon' : 'not-offered'),
    };
}

export class MabelStop {
    private readonly now: () => number;
    private readonly sleep: (ms: number) => Promise<void>;
    private readonly startedAt: number;
    /* the first restart asked for holds it, from the press on */
    private restarting = false;
    private quitting = false;
    private closing = false;

    constructor(private readonly deps: StopDeps) {
        this.now = deps.now ?? monotonicMs;
        this.sleep = deps.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
        this.startedAt = this.now();
    }

    get offered(): boolean {
        return this.deps.offered;
    }

    /** Asks for a restart: null once it is under way (Mabel ends in ANSWER_FIRST_MS), else why not,
     * with nothing stopped. */
    async restart(): Promise<RestartRefusal | null> {
        return this.offered ? this.begin() : 'not-offered';
    }

    /** The updater's: the launcher is there by then, and its restart waits for what refuses it. */
    async restartForUpdate(): Promise<void> {
        for (;;) {
            const why = await this.begin();
            if (why === null || why === 'stopping') return;
            await this.sleep(UPDATE_RETRY_MS);
        }
    }

    /** Stops for good, also when a restart is under way. */
    quit(): void {
        this.quitting = true;
        this.closeOnce();
    }

    private async begin(): Promise<RestartRefusal | null> {
        if (this.restarting || this.quitting) return 'stopping';
        const why = this.refusal();
        if (why !== null) return why;
        this.restarting = true;
        const late = (await this.waitForLook()) ?? this.refusal();
        if (this.quitting) return 'stopping';
        if (late !== null) {
            this.restarting = false;
            return late;
        }
        this.deps.log(`[stop] ${PRODUCT_NAME} restarts`);
        /* nothing to await: `closeOnce` handles its own failures */
        void this.sleep(ANSWER_FIRST_MS).then(() => this.closeOnce());
        return null;
    }

    private refusal(): RestartRefusal | null {
        if (this.deps.uninstall.holding()) return 'uninstalling';
        if (this.deps.onTrial()) return 'update-trial';
        if (this.now() - this.startedAt < RESTART_AFTER_MS) return 'too-soon';
        return null;
    }

    /* a look still held as the process ends gets it killed (end-process.ts): an ordinary one is over
     * in a moment, so it is waited for before anything is stopped */
    private async waitForLook(): Promise<RestartRefusal | null> {
        if (this.deps.evenKilled) return null;
        const until = this.now() + LOOK_WAIT_MS;
        while (this.deps.looks.held() && this.now() < until) await this.sleep(LOOK_POLL_MS);
        return this.deps.looks.held() ? 'disk-look' : null;
    }

    private closeOnce(): void {
        if (this.closing) return;
        this.closing = true;
        /* nothing to await: the process ends in it */
        void this.stop();
    }

    private status = (): number => (this.quitting ? 0 : RESTART_STATUS);

    private async stop(): Promise<void> {
        const { uninstall, close, end, log } = this.deps;
        /* from here no uninstall starts (UNINSTALL-05); the status is asked again at the end */
        void uninstall.stoppingWith(this.status());
        const closed = close().catch((e: unknown) => {
            /* Recovered: what didn't close is logged, and the process ends all the same */
            log(`[stop] ${e instanceof Error ? e.message : String(e)}`);
        });
        await Promise.race([closed, this.sleep(STOP_LIMIT_MS)]);
        await end(() => uninstall.stoppingWith(this.status()));
    }
}
