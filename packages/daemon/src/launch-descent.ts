import fs from 'node:fs';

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

/** What descent needs from /proc/<pid>/stat. */
export interface ProcStat {
    ppid: number;
    startTime: string;
}

/** /proc/<pid>/stat as ProcStat, or null once the process is gone. */
export type ReadProcStat = (pid: number) => ProcStat | null;

/* Fields after the command name, counted from `state` (field 3 in proc(5)). */
const PPID_FIELD = 1;
const START_TIME_FIELD = 19;
/* Far deeper than any launch chain (Steam → reaper → wrapper → pressure-vessel → proton → wine →
 * game is under 15); a longer walk means a loop in a racing /proc read. */
const MAX_DEPTH = 64;

/** ppid and start time from a /proc/<pid>/stat line (the command name may hold spaces and ")"). */
export function procStatFromText(stat: string): ProcStat | null {
    const rparen = stat.lastIndexOf(')');
    if (rparen === -1) return null;
    const fields = stat.slice(rparen + 2).split(' ');
    const ppid = Number(fields[PPID_FIELD]);
    const startTime = fields[START_TIME_FIELD];
    if (!Number.isInteger(ppid) || startTime === undefined || !/^\d+$/.test(startTime)) return null;
    return { ppid, startTime };
}

/** The real /proc. Throws on a stat line the kernel wouldn't write: descent can't be guessed. */
export const readProcStat: ReadProcStat = pid => {
    let text: string;
    try {
        text = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    } catch (e) {
        /* the process exited (ENOENT), or exited while being read (ESRCH) */
        if (e instanceof Error && 'code' in e && (e.code === 'ENOENT' || e.code === 'ESRCH'))
            return null;
        throw e;
    }
    const stat = procStatFromText(text);
    if (!stat) throw new Error(`unreadable /proc/${pid}/stat: ${text.slice(0, 80)}`);
    return stat;
};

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
    if (ppid !== undefined && ppid > 1) {
        throw new Error(
            `/proc/${pid}'s parents run deeper than ${MAX_DEPTH}: a loop in a racing read`,
        );
    }
    return null;
}
