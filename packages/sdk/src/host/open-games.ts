import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { PluginManifest } from '../plugin-package/manifest.js';
import type { SwitchedOff } from '../plugin/index.js';
import { openGame, type OpenedGame, type OpenGameOptions } from './open-game.js';
import { liveFileFor } from '../plugin-package/live-file.js';
import { EngineStops } from './engine-stops.js';
import { engineStopped } from './load-watch.js';
import { logLine } from './log-line.js';
import { errorText, monotonicMs, PluginFault, SwitchedOffError } from './quickjs-guest-core.js';
import { PluginLimits } from './plugin-limits.js';
import { loadQuickJs } from './quickjs-node.js';

/*
 * The games of one plugin by game that are open now (GAMECODE-19): at most two, which with 16 MB
 * each is the 32 MB one plugin gets today. Opening a game that is open answers the open one, so
 * whoever asks (a reader, a pack's views) shares it. A third closes the one used longest ago, but
 * never one being read; with two being read it isn't opened, and the log says why. One
 * `PluginLimits` serves every game of the plugin (GAMECODE-18).
 *
 * The open games share an engine. One that is stopped halfway through a game's code takes them all with it:
 * they are opened again in a new one when next asked for, and a game that had it stopped twice stays off
 * until it is over (PLUGINLOAD-32).
 */

/** The most games of one plugin open at once. */
export const MAX_OPEN_GAMES = 2;

/** How long a game that failed to open is left alone before it is tried again (GAMECODE-26). */
export const OPEN_RETRY_MS = 30_000;

/* an open that had its engine stopped may have held Mabel for 15 seconds, so each doubles the wait
 * up to this, until one works (PLUGINLOAD-37) */
const MAX_OPEN_RETRY_MS = 15 * 60_000;

/* when a reader asks again for a game whose engine is being made: it takes some tens of milliseconds */
const ENGINE_WAIT_MS = 1000;

/** Why a game isn't open. `passing`: it may open if asked again (two games being read, an open
 * that ran over its time), so no one keeps it (GAMECODE-27). */
export interface Refusal {
    reason: string;
    passing: boolean;
}

interface Held {
    opened: OpenedGame;
    /** sessions reading through it now */
    reading: number;
    /** when it was last asked for: a counter, not a clock */
    used: number;
}

export interface OpenGamesOptions extends OpenGameOptions {
    /** makes the engine that takes a stopped one's place: a test's own */
    makeEngine?: () => Promise<QuickJSWASMModule>;
}

export class OpenGames {
    private readonly held = new Map<string, Held>();
    private readonly limits: PluginLimits;
    private uses = 0;
    private readonly now: () => number;
    /* games that failed to open, by game and file hash, until their wait is over */
    private readonly failed = new Map<
        string,
        { refusal: Refusal; retryAt: number; stops: number }
    >();
    /* null while a new one is made in a stopped one's place, and for good when that failed */
    private engine: QuickJSWASMModule | null;
    private hasNoEngine = false;
    private readonly stops = new EngineStops(OPEN_RETRY_MS);
    private readonly readings = new Map<string, number>();

    constructor(
        quickJs: QuickJSWASMModule,
        private readonly which: { dir: string; manifest: PluginManifest },
        private readonly opts: OpenGamesOptions,
    ) {
        this.engine = quickJs;
        this.limits = opts.limits ?? new PluginLimits();
        this.now = opts.now ?? monotonicMs;
    }

    /** The game, open (a game already open is the same one), or why it can't be: a sentence in the core's words. */
    open(gameId: string): OpenedGame | string {
        const answer = this.attempt(gameId);
        return 'reason' in answer ? answer.reason : answer;
    }

    /** `open`, with whether a refusal passes. A game that failed is not run again until
     * `OPEN_RETRY_MS` has gone, whoever asks: a reader looks every tick (GAMECODE-26). */
    attempt(gameId: string): OpenedGame | Refusal {
        this.noticeStop(gameId);
        const have = this.held.get(gameId);
        if (have) {
            have.used = ++this.uses;
            return have.opened;
        }
        const key = `${gameId}\0${liveFileFor(this.which.manifest, gameId).sha256}`;
        const failed = this.failed.get(key);
        if (failed && this.now() < failed.retryAt) return failed.refusal;
        if (this.stops.staysOff(gameId, this.now()))
            return { reason: `${gameId}: off until it is started again`, passing: true };
        const { engine } = this;
        if (!engine) return { reason: `${gameId}: it can't be opened yet`, passing: true };
        const room = this.makeRoom(gameId);
        if (room !== null) return { reason: room, passing: true };
        const opened = this.tryOpen(engine, gameId);
        if ('reason' in opened) {
            const isStopped = engineStopped(engine);
            this.noticeStop(gameId);
            const stops = (failed?.stops ?? 0) + (isStopped ? 1 : 0);
            const waitMs = Math.min(OPEN_RETRY_MS * 2 ** stops, MAX_OPEN_RETRY_MS);
            this.failed.set(key, { refusal: opened, retryAt: this.now() + waitMs, stops });
            return opened;
        }
        this.failed.delete(key);
        this.held.set(gameId, { opened, reading: 0, used: ++this.uses });
        return opened;
    }

    /* Whatever running or describing the game's file does wrong is the game's refusal, never an
     * error out of the caller's tick: the sandbox recorded a plugin's own fault, and the cause is
     * logged here, on the PC only. The answer holds none of the plugin's words. */
    private tryOpen(engine: QuickJSWASMModule, gameId: string): OpenedGame | Refusal {
        try {
            const opened = openGame(
                engine,
                { ...this.which, gameId },
                {
                    ...this.opts,
                    limits: this.limits,
                    onProblem: (record, said, call, goesOn) => {
                        this.opts.onProblem?.(record, said, call, goesOn);
                        this.noticeStop(gameId);
                    },
                    onRestartStopped: () => this.noticeStop(gameId),
                },
            );
            return typeof opened === 'string' ? { reason: opened, passing: false } : opened;
        } catch (e) {
            /* Reported: the refusal is the answer, and its cause is in the PC's log. */
            const cause = logLine(errorText(e));
            this.opts.log(
                `[plugins] ${this.which.manifest.id}: ${gameId} failed to open: ${cause}`,
            );
            /* a time or a switch-off is of the moment; the rest is the file */
            const passing =
                e instanceof SwitchedOffError ||
                (e instanceof PluginFault && e.kind === 'over-time');
            return { reason: `${gameId}: its file failed as it was run`, passing };
        }
    }

    /* Whether the engine was stopped halfway through a plugin's code, seen as the fault is recorded, as a restart fails, or when the
     * plugin is next asked for. It counts against `gameId` only when that was open, for an open's next tries
     * are spaced out instead (PLUGINLOAD-37), and when its code had really run on, not the PC stood still.
     * Nothing may run in such an engine, nor be freed in it: its games are let go as they are, and its memory
     * goes with the last of them. */
    private noticeStop(gameId: string): void {
        if (!this.engine || !engineStopped(this.engine)) return;
        if (this.held.has(gameId)) {
            const name = `${this.which.manifest.id} ${gameId}`;
            const plugin = { name, key: gameId, load: this, engine: this.engine };
            this.opts.log(this.stops.stopped(plugin, this.now()));
        }
        this.held.clear();
        this.engine = null;
        /* nothing waits on it: a failure is logged in it, and readers ask again */
        void this.replaceEngine();
    }

    private async replaceEngine(): Promise<void> {
        try {
            this.engine = await (this.opts.makeEngine ?? loadQuickJs)();
        } catch (e) {
            /* Reported: the plugin's games stay closed until Mabel, or the game's launch, loads it again. */
            this.hasNoEngine = true;
            this.opts.log(
                `[plugins] ${this.which.manifest.id}: no engine to restart it in: ${errorText(e)}`,
            );
        }
    }

    /** How long until the game may be read again, or null when nothing keeps it off: for good once its
     * engine was stopped twice, and never "now" while there is no engine to open it in (PLUGINLOAD-32). */
    switchedOff(gameId: string): SwitchedOff | null {
        this.noticeStop(gameId);
        if (this.hasNoEngine || this.stops.staysOff(gameId, this.now()))
            return { retryInMs: Infinity };
        const waitMs = this.limits.restartWaitMs(this.now());
        if (!this.engine) return { retryInMs: Math.max(ENGINE_WAIT_MS, waitMs ?? 0) };
        return waitMs === null ? null : { retryInMs: waitMs };
    }

    /** Held for as long as a reader reads the game, whatever sessions it has: its stops are counted until then. */
    holdWhileRead(gameId: string): () => void {
        this.readings.set(gameId, (this.readings.get(gameId) ?? 0) + 1);
        let released = false;
        return () => {
            if (released) return;
            released = true;
            const left = (this.readings.get(gameId) ?? 1) - 1;
            this.readings.set(gameId, left);
            if (left === 0) this.stops.readingEnded(gameId);
        };
    }

    /** The game if it is open now; nothing is opened. */
    peek(gameId: string): OpenedGame | undefined {
        return this.held.get(gameId)?.opened;
    }

    /** Marks the game as being read until the returned call: it is never the one closed for a third. */
    hold(gameId: string): () => void {
        const have = this.held.get(gameId);
        if (!have) return () => undefined;
        have.reading++;
        this.stops.beingRead(gameId);
        let released = false;
        return () => {
            if (released) return;
            released = true;
            have.reading--;
        };
    }

    /** The ids of the games open now. */
    openIds(): string[] {
        return [...this.held.keys()];
    }

    dispose(): void {
        for (const { opened } of this.held.values()) opened.dispose();
        this.held.clear();
    }

    /* Closes the game used longest ago that isn't being read when two are open; why not, or null. */
    private makeRoom(gameId: string): string | null {
        if (this.held.size < MAX_OPEN_GAMES) return null;
        const idle = [...this.held]
            .filter(([, h]) => h.reading === 0)
            .sort((a, b) => a[1].used - b[1].used);
        const oldest = idle[0];
        if (!oldest) {
            const why = `${gameId}: not opened, because two games of this plugin are being read`;
            this.opts.log(`[plugins] ${this.which.manifest.id}: ${why}`);
            return why;
        }
        oldest[1].opened.dispose();
        this.held.delete(oldest[0]);
        return null;
    }
}
