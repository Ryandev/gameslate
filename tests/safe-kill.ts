import { guard } from '@gameslate/sdk';

/**
 * `process.kill` for tests: one named process, or the group of one (a negative pid), or an error.
 * To the system 0 is the caller's own process group and -1 everything it may signal, so a test
 * that lost its child's pid stopped the machine it ran on (MUTATION-10).
 */
export function safeKill(kill: typeof process.kill): typeof process.kill {
    return (pid, signal) => {
        guard(Number.isInteger(pid) && Math.abs(pid) > 1, `a test may not signal pid ${pid}`);
        return kill(pid, signal);
    };
}
