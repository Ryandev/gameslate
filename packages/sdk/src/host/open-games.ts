import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { PluginManifest } from '../plugin-package/manifest.js';
import { openGame, type OpenedGame, type OpenGameOptions } from './open-game.js';
import { liveFileFor } from '../plugin-package/live-file.js';
import { logLine } from './log-line.js';
import { errorText, monotonicMs, PluginFault, SwitchedOffError } from './quickjs-guest-core.js';
import { PluginLimits } from './plugin-limits.js';

/*
 * The games of one plugin by game that are open now (GAMECODE-19): at most two, which with 16 MB
 * each is the 32 MB one plugin gets today. Opening a game that is open answers the open one, so
 * whoever asks (a reader, a pack's views) shares it. A third closes the one used longest ago, but
 * never one being read; with two being read it isn't opened, and the log says why. One
 * `PluginLimits` serves every game of the plugin (GAMECODE-18).
 */

/** The most games of one plugin open at once. */
export const MAX_OPEN_GAMES = 2;

/** How long a game that failed to open is left alone before it is tried again (GAMECODE-26). */
export const OPEN_RETRY_MS = 30_000;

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

export class OpenGames {
    private readonly held = new Map<string, Held>();
    private readonly limits: PluginLimits;
    private uses = 0;
    private readonly now: () => number;
    /* games that failed to open, by game and file hash, until their wait is over */
    private readonly failed = new Map<string, { refusal: Refusal; retryAt: number }>();

    constructor(
        private readonly quickJs: QuickJSWASMModule,
        private readonly which: { dir: string; manifest: PluginManifest },
        private readonly opts: OpenGameOptions,
    ) {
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
        const have = this.held.get(gameId);
        if (have) {
            have.used = ++this.uses;
            return have.opened;
        }
        const key = `${gameId}\0${liveFileFor(this.which.manifest, gameId).sha256}`;
        const failed = this.failed.get(key);
        if (failed && this.now() < failed.retryAt) return failed.refusal;
        const room = this.makeRoom(gameId);
        if (room !== null) return { reason: room, passing: true };
        const opened = this.tryOpen(gameId);
        if ('reason' in opened) {
            this.failed.set(key, { refusal: opened, retryAt: this.now() + OPEN_RETRY_MS });
            return opened;
        }
        this.failed.delete(key);
        this.held.set(gameId, { opened, reading: 0, used: ++this.uses });
        return opened;
    }

    /* Whatever running or describing the game's file does wrong is the game's refusal, never an
     * error out of the caller's tick: the sandbox recorded a plugin's own fault, and the cause is
     * logged here, on the PC only. The answer holds none of the plugin's words. */
    private tryOpen(gameId: string): OpenedGame | Refusal {
        try {
            const opened = openGame(
                this.quickJs,
                { ...this.which, gameId },
                { ...this.opts, limits: this.limits },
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

    /** The game if it is open now; nothing is opened. */
    peek(gameId: string): OpenedGame | undefined {
        return this.held.get(gameId)?.opened;
    }

    /** Marks the game as being read until the returned call: it is never the one closed for a third. */
    hold(gameId: string): () => void {
        const have = this.held.get(gameId);
        if (!have) return () => undefined;
        have.reading++;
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
