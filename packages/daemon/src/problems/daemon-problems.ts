import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ProblemRecord } from '@mabelguide/sdk';
import type { SandboxCall } from '@mabelguide/sdk/host';
import { currentOs } from '@mabelguide/sources';
import { recordCrashes, type DaemonBundle } from './crash-record.js';
import type { DaemonPaths } from '../config/daemon-paths.js';
import { WrapperProblems } from '../attach/launch-wrapper.js';
import { ProblemLog } from './problem-log.js';
import { ProblemRoutes } from './problem-routes.js';
import type { ReadingStoppedState } from '../reading-stopped.js';
import type { MabelDaemon } from '../server.js';

/*
 * Where problem records go for each command (docs/specs/reports.md): `mabel daemon` keeps
 * them in its log and records its own crashes; a launch wrapper sends its plugins' records to the
 * daemon; the other commands keep none.
 */

/** The running bundle, whose source map (beside it) was written from the repo's dist/. */
export const DAEMON_BUNDLE: DaemonBundle = {
    file: fileURLToPath(import.meta.url),
    mapHome: 'dist',
};

/** The daemon's problem log, once `mabel daemon` made it: a failed start is recorded too. */
export const daemonProblems: { log: ProblemLog | null } = { log: null };

/**
 * Where a command's problem records go. `installCrashes` is `recordCrashes` but in tests, which
 * check that only the daemon installs it.
 */
export function problemsFor(
    sub: string,
    paths: Pick<DaemonPaths, 'configDir'>,
    coreVersion: string,
    installCrashes: (log: ProblemLog, bundle: DaemonBundle) => void = recordCrashes,
) {
    const log = new ProblemLog({
        file: path.join(paths.configDir, 'problems.json'),
        coreVersion,
        log: line => console.error(line),
    });
    const wrapper = new WrapperProblems();
    if (sub === 'daemon') {
        daemonProblems.log = log;
        installCrashes(log, DAEMON_BUNDLE);
    }
    /* the daemon, once it's made: a failed `poll` stops its game's reading (REPORTS-25) */
    let readingFailed: ((record: ProblemRecord, problemId: number | null) => void) | null = null;
    /* `said`: a plugin's own words, for the PC's own page alone (REPORTS-26). `goesOn`: its reading goes on by
     * itself at once, so the page isn't told it stopped (REPORTS-64) */
    const add = (
        record: ProblemRecord,
        said?: string,
        call?: SandboxCall,
        goesOn = false,
    ): void => {
        const hasStopped = call === 'poll' && !goesOn;
        if (sub === 'daemon') {
            const id = log.add(record, said);
            if (hasStopped) readingFailed?.(record, id);
        } else if (sub === 'run') {
            wrapper.add(record, said);
            if (hasStopped) wrapper.readingFailed(record);
        }
    };
    const tellReading = (to: { reading: Pick<ReadingStoppedState, 'failed'> }) => {
        readingFailed = (record, problemId) => to.reading.failed(record, problemId);
    };
    return { log, wrapper, add, tellReading };
}

/** Serves the log's routes, takes wrappers' records into it, and tells the daemon of a failed
 * read (REPORTS-25). */
export function attachProblems(
    daemon: MabelDaemon,
    problems: Pick<ReturnType<typeof problemsFor>, 'log' | 'tellReading'>,
    webDistDir: string,
    coreVersion: string,
): ProblemLog {
    const { log } = problems;
    const os = `${currentOs().desktop.platformName} ${process.arch}`;
    daemon.setProblems({ log, routes: new ProblemRoutes({ log, coreVersion, webDistDir, os }) });
    problems.tellReading(daemon);
    return log;
}
