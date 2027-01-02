import { spawn } from 'node:child_process';

/* The game of `mabel run -- <game>`: started as the wrapper's own child, read or not. */

export const RUN_USAGE = 'Usage: mabel run -- <executable> [args...]';

/** The failure to say for a child's 'error' event, or null when the child had started (it has a
 * pid): such an error, a signal that could not be delivered say, does not end the run. */
export function unstartedFailure(
    pid: number | undefined,
    command: string,
    err: { code?: string; message: string },
): { text: string; exit: number } | null {
    return pid === undefined ? startFailure(command, err) : null;
}

/** What to say when the game could not be started (FIRSTRUN-24): what went wrong in a
 * player's words, not a stack trace; the exit code the shell expects (127 not found, 126 not run). */
export function startFailure(
    command: string,
    err: { code?: string; message: string },
): { text: string; exit: number } {
    if (err.code === 'ENOENT') {
        const here = command.includes('/') ? '' : ` If it's in this folder, type ./${command}`;
        return { text: `Couldn't find ${command}.${here}`, exit: 127 };
    }
    if (err.code === 'EACCES')
        return {
            text: `${command} isn't allowed to run. If it's a file you downloaded, make it runnable first: chmod +x ${command}`,
            exit: 126,
        };
    return { text: `Couldn't start ${command}: ${err.message}`, exit: 126 };
}

interface StartedGame {
    pid: number | undefined;
    /** its exit code, to come */
    ended: Promise<number>;
}
let started: (StartedGame & { isOver: boolean }) | null = null;
/** The exit code to come of the game this process has started; null before it has. */
export const runningGame = (): Promise<number> | null => started?.ended ?? null;

/** Starts the game on the wrapper's own terminal and passes SIGTERM and SIGINT on to it. One that couldn't
 * start says why, once, and ends as the exit would. While a game runs, asking again gives that game: a fault
 * before the start and the start it didn't stop both ask (PLUGINLOAD-42). */
export function startGame(command: string, args: readonly string[]): StartedGame {
    if (started !== null && !started.isOver) return started;
    const game = { ...launched(command, args), isOver: false };
    started = game;
    /* `ended` never fails, so there is nothing to catch: this only notes that it came */
    void game.ended.then(() => (game.isOver = true));
    return game;
}

function launched(command: string, args: readonly string[]): StartedGame {
    try {
        return spawned(command, args);
    } catch (e) {
        /* Recovered: a command Node won't even try (an empty name, too long a line) is a game that couldn't be
         * started, as one that isn't there is */
        const { text, exit } = startFailure(
            command,
            e instanceof Error ? e : { message: String(e) },
        );
        console.error(`mabel run: ${text}`);
        return { pid: undefined, ended: Promise.resolve(exit) };
    }
}

function spawned(command: string, args: readonly string[]): StartedGame {
    const child = spawn(command, args, {
        stdio: 'inherit',
        env: { ...process.env, MABEL_WRAPPED: '1' },
    });
    const forwardSig = (sig: NodeJS.Signals) => {
        if (!child.pid || child.exitCode !== null) return;
        try {
            child.kill(sig);
        } catch {
            /* Recovered: the game exited between the check and the signal. */
        }
    };
    process.on('SIGTERM', () => forwardSig('SIGTERM'));
    process.on('SIGINT', () => forwardSig('SIGINT'));
    const ended = new Promise<number>(resolve => {
        /* an error after it started (a signal that can't be delivered) is not the end of the run */
        child.on('error', err => {
            const failure = unstartedFailure(child.pid, command, err);
            if (failure === null) return;
            console.error(`mabel run: ${failure.text}`);
            resolve(failure.exit);
        });
        child.on('exit', code => resolve(code ?? 0));
    });
    return { pid: child.pid, ended };
}
