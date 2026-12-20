import { currentOs, processesOf, type ProcStat } from '@gameslate/sources';
import { guard } from '@gameslate/sdk';

export type { ProcStat };

/*
 * The daemon reads memory only from processes descended from a `gameslate run` launch wrapper it
 * knows ("Closing the sandbox" item 4, docs/plugin-architecture.md): putting the wrapper in a
 * game's launch options is the player's consent to read that game. Descent is proved from the
 * kernel's parent links in /proc/<pid>/stat, never from process names, and each wrapper is pinned
 * by its start time, so a pid reused after it exits isn't taken for it.
 */

/** A launch wrapper connected to the daemon: its pid, and its start time (to tell pid reuse). */
export interface KnownWrapper {
    pid: number;
    /** /proc/<pid>/stat's starttime, in clock ticks since boot */
    startTime: string;
}

/** A process's parent and start time, or null once it is gone. */
export type ReadProcStat = (pid: number) => ProcStat | null;

/* Far deeper than any launch chain (Steam → reaper → wrapper → pressure-vessel → proton → wine →
 * game is under 15); a longer walk means a loop in a racing /proc read. */
const MAX_DEPTH = 64;

/** The OS's process table: throws on a record the kernel wouldn't write, as descent can't be guessed. */
export const readProcStat: ReadProcStat = pid => processesOf(currentOs()).stat(pid);

/**
 * The known wrapper `pid` descends from (strictly: a wrapper isn't its own descendant), or null.
 * A wrapper whose pid now belongs to a process started at another time has exited: not trusted.
 */
export function wrapperOf(
    pid: number,
    wrappers: readonly KnownWrapper[],
    readStat: ReadProcStat,
): KnownWrapper | null {
    if (wrappers.length === 0) return null;
    const known = new Map(wrappers.map(w => [w.pid, w]));
    let ppid = readStat(pid)?.ppid;
    for (let depth = 0; ppid !== undefined && ppid > 1 && depth < MAX_DEPTH; depth++) {
        const stat = readStat(ppid);
        if (!stat) return null;
        const wrapper = known.get(ppid);
        if (wrapper && wrapper.startTime === stat.startTime) return wrapper;
        ppid = stat.ppid;
    }
    guard(
        ppid === undefined || !(ppid > 1),
        `process ${pid}'s parents run deeper than ${MAX_DEPTH}: a loop in a racing read`,
    );
    return null;
}
