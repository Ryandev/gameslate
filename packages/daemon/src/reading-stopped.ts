import {
    plainPluginText,
    type PluginManifest,
    type ProblemRecord,
    type ReadingStopped,
} from '@mabelguide/sdk';
import { NEXT_TRY_LOOK_MS, nextTryOf, ToldTry, type NextTry } from './attach/next-try.js';
import type { PinnedSource } from './config/build-pins.js';

/*
 * The game whose plugin failed a read (docs/specs/reports.md, REPORTS-25): set when a plugin's
 * `poll` fails, in the daemon or in a launch wrapper, and gone once that game's next state is
 * read or it stops. The page is told the names from the plugin's manifest, the problem's id and how
 * long until the next try, never anything the plugin's code said.
 */

/** The plugin and the game as the page is told them, or why it can't be said. */
export function readingStoppedOf(
    record: ProblemRecord,
    problemId: number | null,
    manifests: readonly PluginManifest[],
): ReadingStopped | string {
    if (record.source !== 'plugin') return `a ${record.source} record stops no reading`;
    const gameId = record.problem.gameId;
    if (gameId === undefined) return `${record.plugin.id}'s failed read names no game`;
    const manifest = manifests.find(m => m.id === record.plugin.id);
    if (!manifest) return `${record.plugin.id} isn't among the loaded plugins`;
    const game = manifest.games.find(g => g.id === gameId || (g.aliases ?? []).includes(gameId));
    if (!game) return `${record.plugin.id}'s manifest doesn't list ${gameId}`;
    /* the manifest schema holds both to one plain line already; cleaned again here, since the
     * line is the one place a name reaches the player's screen unchecked by a reader (REPORTS-30) */
    const plugin = plainPluginText(manifest.name);
    const title = plainPluginText(game.title);
    if (plugin === null || title === null)
        return `${record.plugin.id}'s names are empty once cleaned`;
    return { gameId, plugin, game: title, problemId };
}

/** What the daemon knows of its own plugins: their manifests, and the sources that read with them. */
export interface ReadingKnown {
    manifests: readonly PluginManifest[];
    sources: readonly PinnedSource[];
}

/** The one game whose reading stopped, if any, and the page told of each change. */
export class ReadingStoppedState {
    private current: { stopped: ReadingStopped; next: ToldTry } | null = null;
    /* looks at the daemon's own next try while its line is up: a restart that fails moves it with no
     * failed read to tell of it */
    private look: ReturnType<typeof setInterval> | undefined;
    /* why the last failure got no line: said once, not at the reader's tick rate */
    private lastWhy: string | null = null;

    constructor(
        /** the plugins as the daemon loaded them, read at each failure */
        private readonly known: () => ReadingKnown,
        private readonly tell: (stopped: ReadingStopped | null) => void,
    ) {}

    /** A plugin's `poll` failed in the daemon: its game's reading stopped, until the game's next
     * state or its stopping. `problemId` is the record's in the log, null when the log couldn't take
     * it. A line the daemon can't name is left out, and the journal says why. */
    failed(record: ProblemRecord, problemId: number | null): void {
        const ask = () => nextTryOf(this.known().sources, record);
        if (!this.show(record, problemId, ask())) return;
        clearInterval(this.look);
        this.look = setInterval(() => this.show(record, problemId, ask()), NEXT_TRY_LOOK_MS);
        this.look.unref();
    }

    /** The same in a launch wrapper, which says when it tries again: the daemon's own plugins don't
     * know. One from before REPORTS-61 doesn't say, and tries again by itself. */
    failedInWrapper(
        record: ProblemRecord,
        problemId: number | null,
        next: NextTry | undefined,
    ): void {
        if (this.show(record, problemId, next === undefined ? 0 : next)) clearInterval(this.look);
    }

    /** The line as it is now, for a screen that connects while it is up: the wait goes on. */
    now(): ReadingStopped | null {
        return this.current && { ...this.current.stopped, retryInMs: this.current.next.left() };
    }

    /* whether the line is up, told only when it says something else than before */
    private show(record: ProblemRecord, problemId: number | null, next: NextTry): boolean {
        const stopped = readingStoppedOf(record, problemId, this.known().manifests);
        if (typeof stopped === 'string') {
            if (stopped !== this.lastWhy) console.error(`[problems] no stopped line: ${stopped}`);
            this.lastWhy = stopped;
            return false;
        }
        const was = this.current;
        const isSame =
            was !== null &&
            was.stopped.gameId === stopped.gameId &&
            was.stopped.plugin === stopped.plugin &&
            was.stopped.game === stopped.game &&
            was.stopped.problemId === stopped.problemId &&
            was.next.isStill(next);
        if (!isSame) {
            this.current = { stopped, next: new ToldTry(next) };
            this.tell({ ...stopped, retryInMs: next });
        }
        return true;
    }

    /** The game's state was read, or the game stopped: its line goes. */
    clear(gameId: string): void {
        if (this.current?.stopped.gameId !== gameId) return;
        clearInterval(this.look);
        this.current = null;
        this.tell(null);
    }
}
