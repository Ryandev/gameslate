/*
 * A process whose program the system won't show (SETTINGS-530): under the installed service the
 * daemon runs in its own user namespace, where `exe`, `cwd`, `maps` and `environ` are refused.
 */

export type RefusalCode = 'EACCES' | 'EPERM';

/** The system refused to show what a process runs. It is not "not a game": the process is never
 * opened or attached to, and only its command line may give a notice (`gameOnCommandLine`). */
export interface PathRefused {
    kind: 'path-refused';
    code: RefusalCode;
}

/* only these two mean "refused"; ENOENT and ESRCH mean the process is gone */
export function refusalCode(e: unknown): RefusalCode | null {
    if (!(e instanceof Error) || !('code' in e)) return null;
    return e.code === 'EACCES' || e.code === 'EPERM' ? e.code : null;
}

let refusalSaid = false;
/** One ordinary line for a run of the daemon (a debug line isn't shown by the installed service):
 * the code and nothing of the process, as every program is refused there (SETTINGS-534). */
export function sayPathRefused(code: RefusalCode): void {
    if (refusalSaid) return;
    refusalSaid = true;
    console.error(
        `GameSlate can't see what some programs on this PC run (/proc refused with ${code}): a game started without its launch option is recognised from its command line, and never read`,
    );
}

const unreadableSaid = new Set<string>();
function sayUnreadable(code: string): void {
    if (unreadableSaid.has(code)) return;
    unreadableSaid.add(code);
    console.error(`GameSlate couldn't read a process (${code}): it is skipped`);
}

let codelessSaid = false;
/* the error's name only: its message may hold a path */
function sayCodeless(e: unknown): void {
    if (codelessSaid) return;
    codelessSaid = true;
    const name = e instanceof Error ? e.name : typeof e;
    console.error(`GameSlate couldn't read a process (${name}, no system code): it is skipped`);
}

/** What a failure to read a process means: it is `gone` (ENOENT, ESRCH), refused, or `unreadable`
 * for another system error (skipped, said once per code). A failure with no system code is
 * unreadable too, said once by name: it must not escape a timer and end the wrapper
 * (SETTINGS-536). */
export function readFailureOf(e: unknown): PathRefused | { kind: 'gone' } | { kind: 'unreadable' } {
    const refused = refusalCode(e);
    if (refused !== null) {
        sayPathRefused(refused);
        return { kind: 'path-refused', code: refused };
    }
    if (!(e instanceof Error && 'code' in e)) {
        sayCodeless(e);
        return { kind: 'unreadable' };
    }
    if (e.code === 'ENOENT' || e.code === 'ESRCH') return { kind: 'gone' };
    sayUnreadable(String(e.code));
    return { kind: 'unreadable' };
}
