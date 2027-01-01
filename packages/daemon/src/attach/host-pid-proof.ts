import { wrapperOf, type KnownWrapper, type ReadProcStat } from './launch-descent.js';

/** At most this many proved pids are remembered: a game has a handful. */
const REMEMBERED = 64;

/**
 * Whether a process id a launch wrapper named is the host's (SETTINGS-545). A wrapper in another
 * process namespace sends that namespace's number, which here is some other process, so a pid is
 * proved only when it descends from a wrapper the daemon knows. A pid once proved stays proved
 * while it is the same process (same start time), whether it has since exited or its wrapper's
 * connection has closed: the question keeps what it showed (SETTINGS-540). Never proved is not
 * proved, whether or not such a process is here.
 */
export function hostPidProof(
    wrappers: () => readonly KnownWrapper[],
    readStat: ReadProcStat,
): (pid: number) => boolean {
    const proved = new Map<number, string>();
    return pid => {
        try {
            const stat = readStat(pid);
            const before = proved.get(pid);
            if (before !== undefined) return stat === null || stat.startTime === before;
            if (stat === null || wrapperOf(pid, wrappers(), readStat) === null) return false;
            if (proved.size >= REMEMBERED) proved.delete([...proved.keys()][0] ?? pid);
            proved.set(pid, stat.startTime);
            return true;
        } catch {
            /* Recovered: a process record the kernel wouldn't write, or a walk too long, proves nothing: the pid is not looked at */
            return false;
        }
    };
}
