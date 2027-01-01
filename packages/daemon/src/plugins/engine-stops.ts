import { CLOSE_AFTER_MS } from './opener-keys.js';

/** How often a plugin's engine may be stopped halfway through its code in one game before the plugin
 * stays off: it is restarted once (PLUGINLOAD-32). */
const STOPS_IN_ONE_GAME = 2;

/**
 * Whose engines were stopped halfway, by what the opener keeps each plugin by. Each stop holds the
 * daemon for most of a second, so the second in one game is the last. The game is over when its reading
 * ends. One that never began to be read has no end to see: it is over once nobody has asked for
 * the plugin for as long as an open one is kept.
 */
export class EngineStops {
    private readonly stops = new Map<string, { count: number; askedAt: number }>();
    private readonly read = new Set<string>();

    /** the engine was stopped; whether the plugin now stays off until its game is over */
    note(key: string, now: number): boolean {
        const count = (this.stops.get(key)?.count ?? 0) + 1;
        this.stops.set(key, { count, askedAt: now });
        return count >= STOPS_IN_ONE_GAME;
    }

    staysOff(key: string, now: number): boolean {
        const stopped = this.stops.get(key);
        if (!stopped) return false;
        /* a game being read ends when its reading does, however seldom this is asked */
        if (!this.read.has(key) && now - stopped.askedAt >= CLOSE_AFTER_MS) {
            this.stops.delete(key);
            return false;
        }
        stopped.askedAt = now;
        return stopped.count >= STOPS_IN_ONE_GAME;
    }

    /** a session of the game was made, so its reading has an end */
    sessionMade(key: string): void {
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
}
