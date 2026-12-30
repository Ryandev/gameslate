import {
    plainPluginText,
    type PluginManifest,
    type ProblemRecord,
    type ReadingStopped,
} from '@mabelguide/sdk';

/*
 * The game whose plugin failed a read (docs/specs/reports.md, REPORTS-25): set when a plugin's
 * `poll` fails, in the daemon or in a launch wrapper, and gone once that game's next state is
 * read or it stops. The page is told the names from the plugin's manifest and the problem's id,
 * never anything the plugin's code said.
 */

/** "<plugin> stopped reading <game>." as the page is told it, or why it can't be said. */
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

/** The one game whose reading stopped, if any, and the page told of each change. */
export class ReadingStoppedState {
    private current: ReadingStopped | null = null;
    /* why the last failure got no line: said once, not at the reader's tick rate */
    private lastWhy: string | null = null;

    constructor(
        /** the plugins' manifests as the daemon loaded them, read at each failure */
        private readonly manifests: () => readonly PluginManifest[],
        private readonly tell: (stopped: ReadingStopped | null) => void,
    ) {}

    /** A plugin's `poll` failed: "<plugin> stopped reading <game>." until the game's next state
     * or its stopping. `problemId` is the record's in the log, null when the log couldn't take
     * it. A line the daemon can't name is left out, and the journal says why. */
    failed(record: ProblemRecord, problemId: number | null): void {
        const next = readingStoppedOf(record, problemId, this.manifests());
        if (typeof next !== 'string') return this.show(next);
        if (next !== this.lastWhy) console.error(`[problems] no stopped line: ${next}`);
        this.lastWhy = next;
    }

    private show(next: ReadingStopped): void {
        const was = this.current;
        if (
            was?.gameId === next.gameId &&
            was.plugin === next.plugin &&
            was.game === next.game &&
            was.problemId === next.problemId
        )
            return;
        this.current = next;
        this.tell(next);
    }

    /** The game's state was read, or the game stopped: its line goes. */
    clear(gameId: string): void {
        if (this.current?.gameId !== gameId) return;
        this.current = null;
        this.tell(null);
    }
}
