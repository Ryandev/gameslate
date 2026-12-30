import { monotonicMs } from '@mabelguide/sources';

/** How long a game's announcements are folded into one (MAP-54). */
export const ASSETS_ANNOUNCE_WINDOW_MS = 500;

/** The clock and timers the announcer keeps time with; tests move them by hand. */
export interface AnnounceTime {
    now: () => number;
    setTimer: (fn: () => void, ms: number) => void;
}

const realTime: AnnounceTime = {
    now: monotonicMs,
    /* unref'd: a pending announcement never keeps the daemon from exiting */
    setTimer: (fn, ms) => void setTimeout(fn, ms).unref(),
};

interface GameWindow {
    /** the clock reading when this game was last said */
    lastAt: number;
    /** an announcement waits for the window to end */
    waiting: boolean;
}

/**
 * Says `assets:updated` for a game at most once per window while a build's parts land (MAP-54):
 * the first goes out at once, those that follow become one, sent when the window ends.
 */
export class AssetsAnnouncer {
    private readonly games = new Map<string, GameWindow>();

    constructor(
        private readonly say: (gameId: string) => void,
        private readonly time: AnnounceTime = realTime,
    ) {}

    announce(gameId: string): void {
        const now = this.time.now();
        const game = this.games.get(gameId);
        if (game?.waiting === true) return;
        if (game === undefined || now - game.lastAt >= ASSETS_ANNOUNCE_WINDOW_MS) {
            this.games.set(gameId, { lastAt: now, waiting: false });
            this.say(gameId);
            return;
        }
        game.waiting = true;
        this.time.setTimer(
            () => {
                game.waiting = false;
                game.lastAt = this.time.now();
                this.say(gameId);
            },
            ASSETS_ANNOUNCE_WINDOW_MS - (now - game.lastAt),
        );
    }
}

/** `say` for each call of a build, folded as the announcer does (MAP-54). */
export function coalescedAssetsUpdated(say: (gameId: string) => void): (gameId: string) => void {
    const announcer = new AssetsAnnouncer(say);
    return gameId => announcer.announce(gameId);
}
