import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { engineHung } from './load-watch.js';

/** How often a plugin's engine may be stopped halfway through its code in one game before the plugin
 * stays off: it is restarted once (PLUGINLOAD-32). */
const STOPS_IN_ONE_GAME = 2;

interface Stops {
    count: number;
    askedAt: number;
    load: object;
}

/**
 * Whose engines were stopped halfway by code that didn't end, by what the opener keeps each plugin by. Each
 * stop holds Mabel for some 2 to 3 seconds, so the second in one game is the last. The game is over when its
 * reading ends. One that never began to be read has no end to see: it is over once nobody has asked for
 * the plugin for `unaskedMs`.
 */
export class EngineStops {
    private readonly stops = new Map<string, Stops>();
    private readonly read = new Set<string>();

    constructor(private readonly unaskedMs: number) {}

    /** the engine of the plugin, loaded as `load`, was stopped; whether it now stays off until its game is over */
    note(key: string, load: object, now: number): boolean {
        const count = (this.stops.get(key)?.count ?? 0) + 1;
        this.stops.set(key, { count, askedAt: now, load });
        return count >= STOPS_IN_ONE_GAME;
    }

    /** counts the stop of `engine`, which ran `name`, when its code had really run on and no busy PC held it up; what the
     * PC's log says of it */
    stopped(
        plugin: { name: string; key: string; load: object; engine: QuickJSWASMModule },
        now: number,
    ): string {
        const said = (next: string) => `[plugins] ${plugin.name}: stopped past its time; ${next}`;
        if (!engineHung(plugin.engine))
            return said('this PC was busy, so it is restarted as a slow plugin is');
        const staysOff = this.note(plugin.key, plugin.load, now);
        return said(staysOff ? 'off until its game is started again' : 'restarting once');
    }

    staysOff(key: string, now: number): boolean {
        const stopped = this.stops.get(key);
        if (!stopped) return false;
        /* a game being read ends when its reading does, however seldom this is asked */
        if (!this.read.has(key) && now - stopped.askedAt >= this.unaskedMs) {
            this.stops.delete(key);
            return false;
        }
        stopped.askedAt = now;
        return stopped.count >= STOPS_IN_ONE_GAME;
    }

    /** the game is being played, read here or by its launch wrapper, so it has an end */
    beingRead(key: string): void {
        this.read.add(key);
    }

    /** nobody reads the game any more */
    readingEnded(key: string): void {
        if (this.read.delete(key)) this.stops.delete(key);
    }

    gameOver(key: string): void {
        this.read.delete(key);
        this.stops.delete(key);
    }

    /** the plugins are loaded as `loads` now: another version of one owes nothing for the last */
    reloaded(loads: ReadonlySet<object>): void {
        for (const [key, { load }] of [...this.stops]) if (!loads.has(load)) this.stops.delete(key);
    }
}
