import type { IpcEndpoint } from '@mabelguide/sources';
import { DaemonLink } from './launch-wrapper.js';
import { startGame, type StartedGame } from './start-game.js';

/** A `mabel run` begun before the plugins load (PLUGINLOAD-53, 56): the game is started, a direct
 * child of the wrapper as ever, and the wrapper has said hello to the daemon. What reads the game
 * comes after (PLUGINLOAD-04). */
export interface EarlyLaunch {
    game: StartedGame;
    link: DaemonLink;
    /** whether the game has ended, so that what is loading for it can stop (PLUGINLOAD-54) */
    hasEnded(): boolean;
}

let begun: EarlyLaunch | null = null;

/** Lets go of the link a launch made, when Mabel failed after it: the game runs on, and the daemon is not
 * left believing that a wrapper is reading it (PLUGINLOAD-58). */
export function dropEarlyLink(): void {
    begun?.link.end();
}

/**
 * Starts the game, then introduces the wrapper to the daemon: what a player waits for is the game,
 * not the plugins. Null when there is no game named, or no way to reach the daemon by: the wrapper
 * says so itself, as it did, and starts nothing here.
 */
export function beginLaunch(command: readonly string[], endpoint: IpcEndpoint): EarlyLaunch | null {
    const [program, ...rest] = command;
    if (program === undefined || endpoint.kind === 'none') return null;
    const game = startGame(program, rest);
    const link = new DaemonLink(endpoint.path);
    let over = false;
    /* the game's end is said by the command that waits for it; this only notes that it came */
    void game.ended.then(() => {
        over = true;
    });
    begun = { game, link, hasEnded: () => over };
    return begun;
}
