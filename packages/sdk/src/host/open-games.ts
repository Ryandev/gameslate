import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { PluginManifest } from '../plugin-package/manifest.js';
import { openGame, type OpenedGame, type OpenGameOptions } from './open-game.js';
import { PluginFault } from './quickjs-guest-core.js';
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

    constructor(
        private readonly quickJs: QuickJSWASMModule,
        private readonly which: { dir: string; manifest: PluginManifest },
        private readonly opts: OpenGameOptions,
    ) {
        this.limits = opts.limits ?? new PluginLimits();
    }

    /** The game, open (a game already open is the same one), or why it can't be: a sentence in the core's words. */
    open(gameId: string): OpenedGame | string {
        const have = this.held.get(gameId);
        if (have) {
            have.used = ++this.uses;
            return have.opened;
        }
        const room = this.makeRoom(gameId);
        if (room !== null) return room;
        const opened = this.tryOpen(gameId);
        if (typeof opened === 'string') return opened;
        this.held.set(gameId, { opened, reading: 0, used: ++this.uses });
        return opened;
    }

    /* A plugin's own failure while its file loads is recorded by its sandbox (the problem
     * record) and is the game's refusal here; the plugin's words are in neither. Any other error
     * is the core's own bug and goes on. */
    private tryOpen(gameId: string): OpenedGame | string {
        try {
            return openGame(
                this.quickJs,
                { ...this.which, gameId },
                { ...this.opts, limits: this.limits },
            );
        } catch (e) {
            if (!(e instanceof PluginFault)) throw e;
            /* Reported: the sandbox recorded the fault, and the caller logs this refusal. */
            return `${gameId}: its file failed as it was run`;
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
