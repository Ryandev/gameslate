import { startGame } from '../attach/start-game.js';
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
