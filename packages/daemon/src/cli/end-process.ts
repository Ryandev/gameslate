/*
 * The last step of the daemon's shutdown (docs/specs/settings.md, SETTINGS-891). `process.exit` waits
 * for every thread to end, and a look at the disk that is stuck on a drive that stopped answering
 * never does, so the daemon would never stop. The thread cannot be told to end: it is inside the
 * system's call. With a look held the process is killed instead.
 */

/** Ends the process by killing it: no thread is waited for. Its exit code is the system's (137 on
 * Linux, 1 on Windows), not the one given, so the Windows launcher, which starts the daemon again
 * only for exactly RESTART_STATUS, stops instead of restarting. */
export function killSelf(code: number): void {
    process.exitCode = code;
    process.kill(process.pid, 'SIGKILL');
}

/** How the process ends: tests pass their own; the daemon's are the process's. */
interface Ending {
    exit: (code: number) => void;
    forceExit: (code: number) => void;
    log: (line: string) => void;
    /** resolves after `ms`; and the monotonic clock, so a test steps both */
    sleep: (ms: number) => Promise<void>;
    now: () => number;
}

const PROCESS_ENDING: Ending = {
    exit: code => process.exit(code),
    forceExit: killSelf,
    log: line => console.error(line),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    now: () => performance.now(),
};

/** How long an ordinary look under way is given to end before the process is killed. */
export const LOOK_GRACE_MS = 5_000;
const POLL_MS = 100;

/** Ends the process with the status `status` gives at that moment (a Quit may come while a look is
 * waited for): as `exit` when no look is held, also when the look ends within the grace
 * (an ordinary look is not a stuck one: the exit code, 75 or 98, is kept); killed when one is
 * still held after it. */
export async function endProcess(
    status: () => number,
    looks: { held(): boolean },
    how: Ending = PROCESS_ENDING,
): Promise<void> {
    const until = how.now() + LOOK_GRACE_MS;
    while (looks.held() && how.now() < until) await how.sleep(POLL_MS);
    if (!looks.held()) return how.exit(status());
    how.log(
        '[shutdown] a look at a game folder is stuck on the disk: ending without waiting for it',
    );
    how.forceExit(status());
}
