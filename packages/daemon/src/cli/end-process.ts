/*
 * The last step of the daemon's shutdown (docs/specs/settings.md, SETTINGS-863). `process.exit` waits
 * for every thread to end, and a look at the disk that is stuck on a drive that stopped answering
 * never does, so the daemon would never stop. The thread cannot be told to end: it is inside the
 * system's call. With a look held the process is killed instead.
 */

/** Ends the process by killing it: no thread is waited for. Its exit code is the system's (137 on
 * Linux, 1 on Windows), not the one given, so the Windows launcher, which starts the daemon again
 * only for exactly RESTART_TO_UPDATE, stops instead of restarting. */
export function killSelf(code: number): void {
    process.exitCode = code;
    process.kill(process.pid, 'SIGKILL');
}

/** How the process ends: tests pass their own; the daemon's are the process's. */
interface Ending {
    exit: (code: number) => void;
    forceExit: (code: number) => void;
    log: (line: string) => void;
}

const PROCESS_ENDING: Ending = {
    exit: code => process.exit(code),
    forceExit: killSelf,
    log: line => console.error(line),
};

export function endProcess(
    code: number,
    looks: { held(): boolean },
    how: Ending = PROCESS_ENDING,
): void {
    if (!looks.held()) return how.exit(code);
    how.log(
        '[shutdown] a look at a game folder is stuck on the disk: ending without waiting for it',
    );
    how.forceExit(code);
}
