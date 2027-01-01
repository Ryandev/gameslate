import { spawn } from 'node:child_process';

/* The game of `mabel run -- <game>`: started as the wrapper's own child, read or not. */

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

let running: Promise<number> | null = null;
/** The exit code to come of the game this process has started; null before it has. */
export const runningGame = (): Promise<number> | null => running;

/** Starts the game on the wrapper's own terminal and passes SIGTERM and SIGINT on to it. `ended` is its exit
 * code; one that couldn't start says why, once, and ends as the exit would. */
export function startGame(
    command: string,
    args: readonly string[],
): { pid: number | undefined; ended: Promise<number> } {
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
    running = ended;
    return { pid: child.pid, ended };
}
