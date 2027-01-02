import fs from 'node:fs';
import path from 'node:path';
import { RECORD_FILE } from './build-record.js';
import { ASSETS_MANIFEST, MANIFEST } from './writer.js';

/** How often the live game's maps are looked at for a build another process made (MAP-663). */
export const MAPS_WATCH_MS = 2000;

/** the files every build writes as its parts land and when it ends */
const WRITTEN = [MANIFEST, ASSETS_MANIFEST, RECORD_FILE];

function stampOf(file: string): string {
    try {
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        return stat ? `${stat.mtimeMs}:${stat.size}` : 'none';
    } catch {
        /* Recovered: a folder that can't be looked at reads as such, so its return is a change; what
         * is wrong with it is said where the maps themselves are asked for */
        return 'unreadable';
    }
}

const mapsStamp = (outDir: string): string =>
    WRITTEN.map(file => stampOf(path.join(outDir, file))).join('\n');

/**
 * Tells of the live game's maps changing on disk by other hands than the daemon's own job: the
 * `extract-assets` command is a process of its own, and nothing it does reaches the daemon (MAP-663).
 * Three files' times are asked for, of one game.
 */
export class MapsWatch {
    private last: { gameId: string; stamp: string } | null = null;
    private timer: NodeJS.Timeout | null = null;

    constructor(
        private readonly localAssetsDir: string,
        private readonly liveGame: () => string | null,
        private readonly changed: (gameId: string) => void,
    ) {}

    start(): void {
        this.timer ??= setInterval(() => this.look(), MAPS_WATCH_MS);
    }

    stop(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }

    /** The screens were just told of `gameId`'s maps: what is on disk now is no news. */
    told(gameId: string): void {
        if (this.last?.gameId === gameId) this.last = this.seen(gameId);
    }

    private seen(gameId: string) {
        return { gameId, stamp: mapsStamp(path.join(this.localAssetsDir, gameId)) };
    }

    private look(): void {
        const gameId = this.liveGame();
        const before = this.last;
        this.last = gameId === null ? null : this.seen(gameId);
        /* a game's first look is where its changes are counted from: a screen loads its maps itself */
        if (gameId === null || before?.gameId !== gameId) return;
        if (before.stamp !== this.last?.stamp) this.changed(gameId);
    }
}
