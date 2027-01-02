import { PluginFault } from '@mabelguide/sdk/host';
import type { PluginManifest } from '@mabelguide/sdk';
import type { InspectOptions } from '@mabelguide/sdk/host';
import { keyOf } from './opener-keys.js';
import { reasonOf } from './loader.js';

/* What the engine opener remembers of opens that failed (PLUGINLOAD-08, 21). */

/** Failures of one plugin's open in a row before the player is told (PLUGINLOAD-08). */
export const FAILURES_BEFORE_NOTICE = 3;

interface Failure {
    pluginId: string;
    gameId: string | undefined;
    at: number;
    count: number;
    /* how many of them ran out of time: another kind of failure between two doesn't make the next one cheap */
    ranOut: number;
    reason: string;
    notice: string | null;
}

export interface FailureSpeech {
    log: (line: string) => void;
    /** tells the player, or takes back `onlyIf` the notice given */
    say?: (notice: string | null, onlyIf?: string) => void;
}

/** How long a plugin that failed to open is left alone: the 30 seconds of PLUGINLOAD-08, until that
 * is built, so a plugin that fails costs one engine in the time, not one at every look (PLUGINLOAD-21). */
export const RETRY_FAILED_OPEN_AFTER_MS = 30_000;

/** The longest wait after an open that ran out of its time. Such an open can hold the daemon's thread for
 * 15 seconds (PLUGINLOAD-34), so each doubles the wait, until one works (PLUGINLOAD-37). */
export const MAX_RETRY_WAIT_MS = 15 * 60_000;

/** Why an open failed. */
export interface OpenFailure {
    reason: string;
    /** its code was stopped for its time */
    ranOut: boolean;
}

/** What was thrown while a plugin's code was started. */
export const failureOf = (error: unknown): OpenFailure => ({
    reason: `it would not start (${reasonOf(error)})`,
    ranOut: error instanceof PluginFault && error.kind === 'over-time',
});

/* by plugin id and file, as the limits are: a good update does not wait out an old file's failure */
export class OpenFailures {
    private readonly failures = new Map<string, Failure>();

    constructor(private readonly speech: FailureSpeech) {}

    /** When this plugin (and game) file last failed to open, or null. */
    lastAt(manifest: PluginManifest, gameId: string | undefined): number | null {
        return this.failures.get(keyOf(manifest, gameId))?.at ?? null;
    }

    /** Whether it failed so lately that it is left alone. */
    justNow(manifest: PluginManifest, gameId: string | undefined, now: number): boolean {
        const failed = this.failures.get(keyOf(manifest, gameId));
        if (!failed) return false;
        const waitMs = Math.min(RETRY_FAILED_OPEN_AFTER_MS * 2 ** failed.ranOut, MAX_RETRY_WAIT_MS);
        return now - failed.at < waitMs;
    }

    /* The log says each reason once (the retry is every 30 s, or slower); the player is told, in the core's words,
     * from the third failure in a row (the second once one ran out of time, for the third is then
     * minutes away: PLUGINLOAD-37), and again at each failure after, so a line that replaced the
     * notice brings it back (PLUGINLOAD-08). The reason can hold the plugin's own words, so it goes no
     * further than the PC's log. */
    failed(
        manifest: PluginManifest,
        gameId: string | undefined,
        { reason, ranOut }: OpenFailure,
        now: number,
    ): void {
        const key = keyOf(manifest, gameId);
        const name = gameId === undefined ? manifest.id : `${manifest.id} ${gameId}`;
        const before = this.failures.get(key);
        const count = (before?.count ?? 0) + 1;
        if (before?.reason !== reason)
            this.speech.log(`[plugins] ${name} could not be opened: ${reason}`);
        const timesOut = (before?.ranOut ?? 0) + (ranOut ? 1 : 0);
        let notice = before?.notice ?? null;
        if (count >= (timesOut > 0 ? FAILURES_BEFORE_NOTICE - 1 : FAILURES_BEFORE_NOTICE)) {
            notice =
                gameId === undefined
                    ? `The plugin ${manifest.id} could not be started, so its games can't be read now. The reason is in Mabel's log on this PC.`
                    : `The plugin ${manifest.id} could not be started for ${gameId}, so that game can't be read now. The reason is in Mabel's log on this PC.`;
            this.speech.say?.(notice);
        }
        this.failures.set(key, {
            pluginId: manifest.id,
            gameId,
            at: now,
            count,
            ranOut: timesOut,
            reason,
            notice,
        });
    }

    /* an open that worked ends the run of failures of every file of the plugin for that game, and takes
     * back the notices they caused. A failure of the other shape (the plugin failed as one file and is
     * now a file for each game, or the reverse) is about a file that is gone, so it goes too: a game
     * that still fails says itself again at its next failure. */
    opened(manifest: PluginManifest, gameId: string | undefined): void {
        for (const [key, failed] of [...this.failures]) {
            if (failed.pluginId !== manifest.id) continue;
            const otherShape = (failed.gameId === undefined) !== (gameId === undefined);
            if (failed.gameId === gameId || otherShape) {
                this.failures.delete(key);
                this.takeBack(failed);
            }
        }
    }

    /* a reload removed plugins: a notice kept for one is about code that is gone, and so is what is
     * remembered of its failures */
    kept(pluginIds: { has(id: string): boolean }): void {
        for (const [key, failed] of [...this.failures])
            if (!pluginIds.has(failed.pluginId)) {
                this.failures.delete(key);
                this.takeBack(failed);
            }
    }

    private takeBack(failed: Failure): void {
        if (failed.notice === null) return;
        this.speech.say?.(null, failed.notice);
        failed.notice = null;
    }
}

/** A plugin's close that failed: in the PC's log, and as a problem of the plugin. */
export function closeFailed(
    { id, version, sdkApi }: PluginManifest,
    { log, onProblem }: { log: (line: string) => void; onProblem?: InspectOptions['onProblem'] },
    e: unknown,
): void {
    log(`[plugins] ${id}: closing failed: ${e instanceof Error ? e.message : String(e)}`);
    /* a record has no field for the plugin's own words: only that it threw */
    onProblem?.(
        { source: 'plugin', plugin: { id, version, sdkApi }, problem: { kind: 'threw' } },
        undefined,
        'closeSession',
        false,
    );
}
