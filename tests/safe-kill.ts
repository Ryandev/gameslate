/**
 * `process.kill` for tests: one named process, or the group of one (a negative pid), or an error.
 * To the system 0 is the caller's own process group and -1 everything it may signal, so a test
 * that lost its child's pid stopped the machine it ran on (MUTATION-10).
 */
export function safeKill(kill: typeof process.kill): typeof process.kill {
    return (pid, signal) => {
        if (!Number.isInteger(pid) || Math.abs(pid) <= 1) {
            /* not the sdk's guard(): the sdk's own run mutates it, and this must hold when it doesn't */
            throw new Error(`a test may not signal pid ${pid}`);
        }
        return kill(pid, signal);
    };
}
