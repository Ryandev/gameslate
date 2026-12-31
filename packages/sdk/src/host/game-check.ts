/* The install check goes game by game under one time limit (GAMECODE-22). */

/** One limit for the whole check, not one for each game. Proposed (docs/specs/plugin-games.md),
 * until the lead decides. */
export const INSTALL_CHECK_LIMIT_MS = 60_000;

export interface RefusedGame {
    game: string;
    problem: string;
}

export interface GameCheckOptions {
    games: readonly string[];
    /** opens one game and says why it can't run, or null */
    openGame: (gameId: string) => string | null;
    /** milliseconds, monotonic */
    now: () => number;
    /** lets the daemon answer its pages: called between two games */
    yieldToLoop: () => Promise<void>;
    limitMs?: number;
}

/** Why the check refuses, naming the first game it won't open, or null when every game opened. */
export async function checkGamesOneByOne(opts: GameCheckOptions): Promise<RefusedGame | null> {
    const limitMs = opts.limitMs ?? INSTALL_CHECK_LIMIT_MS;
    const started = opts.now();
    for (const [index, game] of opts.games.entries()) {
        if (index > 0) await opts.yieldToLoop();
        if (opts.now() - started >= limitMs) {
            return {
                game,
                problem: `the check took longer than ${limitMs / 1000} seconds, so it stopped before this game`,
            };
        }
        const problem = opts.openGame(game);
        if (problem !== null) return { game, problem };
    }
    return null;
}
