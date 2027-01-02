import { runUsage, startGame } from '../attach/start-game.js';
import type { DaemonPaths } from '../config/daemon-paths.js';
import { oldNodeLine } from './node-floor.js';

/** The game and its arguments in `run -- <game> [args...]`. */
export function gameOf(args: readonly string[]): string[] {
    const sep = args.indexOf('--');
    return args.slice(sep === -1 ? 1 : sep + 1);
}

/**
 * `mabel run` where Mabel can't read: on a Node too old to open a plugin, or with a socket path too long to
 * reach the daemon by. The player's game starts all the same, unread. Its exit code, or null when Mabel can
 * read, and the wrapper goes on.
 */
export async function runUnread(
    args: readonly string[],
    paths: Pick<DaemonPaths, 'ipcPathProblem'>,
    nodeVersion: string = process.versions.node,
): Promise<number | null> {
    /* an old Node's line is said already, as Mabel was loaded (stop-on-old-node.ts) */
    const isOldNode = oldNodeLine(nodeVersion, args) !== null;
    if (!isOldNode && paths.ipcPathProblem === null) return null;
    const [command, ...rest] = gameOf(args);
    /* no game to start: the wrapper says how it is used */
    if (command === undefined) return null;
    if (paths.ipcPathProblem !== null) console.error(paths.ipcPathProblem);
    return startGame(command, rest).ended;
}

let isSaid = false;
function sayOnce(e: unknown): void {
    if (isSaid) return;
    isSaid = true;
    const [why] = (e instanceof Error ? e.message : String(e)).split('\n');
    console.error(`mabel run: something in Mabel failed, so it may not read this game: ${why}`);
}

/**
 * After something in Mabel failed under `mabel run`: one line says why, and the game starts, or, when it had
 * started, is waited for. Whether Mabel reads it isn't known: the rest of the start may have gone on. The game's
 * exit code; null for another command.
 */
export async function runAfterFailure(
    args: readonly string[],
    e: unknown,
    mabelCommand: () => string,
): Promise<number | null> {
    if (args[0] !== 'run') return null;
    const [command, ...rest] = gameOf(args);
    if (command === undefined) {
        console.error(runUsage(mabelCommand()));
        return 2;
    }
    sayOnce(e);
    return startGame(command, rest).ended;
}
