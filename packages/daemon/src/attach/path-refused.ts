/*
 * A process whose program the system won't show (SETTINGS-440): under the installed service the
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
 * the code and nothing of the process, as every program is refused there (SETTINGS-444). */
export function sayPathRefused(code: RefusalCode): void {
    if (refusalSaid) return;
    refusalSaid = true;
    console.error(
        `GameSlate can't see what the programs on this PC run (/proc refused with ${code}): a game started without its launch option is recognised from its command line, and never read`,
    );
}
