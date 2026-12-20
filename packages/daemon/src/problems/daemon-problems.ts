import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ProblemRecord } from '@gameslate/sdk';
import { currentOs } from '@gameslate/sources';
import { recordCrashes, type DaemonBundle } from './crash-record.js';
import type { DaemonPaths } from '../config/daemon-paths.js';
import { WrapperProblems } from '../attach/launch-wrapper.js';
import { ProblemLog } from './problem-log.js';
import { ProblemRoutes } from './problem-routes.js';
import type { GameSlateDaemon } from '../server.js';

/*
 * Where problem records go for each command (docs/specs/reports.md): `gameslate daemon` keeps
 * them in its log and records its own crashes; a launch wrapper sends its plugins' records to the
 * daemon; the other commands keep none.
 */

/** The running bundle, whose source map (beside it) was written from the repo's dist/. */
export const DAEMON_BUNDLE: DaemonBundle = {
    file: fileURLToPath(import.meta.url),
    mapHome: 'dist',
};

/** The daemon's problem log, once `gameslate daemon` made it: a failed start is recorded too. */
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
    /* `said`: a plugin's own words, for the PC's own page alone (REPORTS-26) */
    const add = (record: ProblemRecord, said?: string): void => {
        if (sub === 'daemon') log.add(record, said);
        else if (sub === 'run') wrapper.add(record, said);
    };
    return { log, wrapper, add };
}

/** Serves the log's routes and takes wrappers' records into it. */
export function attachProblems(
    daemon: GameSlateDaemon,
    log: ProblemLog,
    webDistDir: string,
    coreVersion: string,
): ProblemLog {
    const os = `${currentOs().desktop.platformName} ${process.arch}`;
    daemon.setProblems({ log, routes: new ProblemRoutes({ log, coreVersion, webDistDir, os }) });
    return log;
}
