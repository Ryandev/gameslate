import type { ProcStat } from '../os.js';

/* Fields after the command name, counted from `state` (field 3 in proc(5)). */
const PPID_FIELD = 1;
const START_TIME_FIELD = 19;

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
