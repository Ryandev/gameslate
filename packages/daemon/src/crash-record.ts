import type { ProblemRecord } from '@gameslate/sdk';
import { bundleFrames, namedPositions } from './code-positions.js';
import type { ProblemLog } from './problem-log.js';

/*
 * The daemon's own crash, as a problem record (docs/specs/reports.md, REPORTS-17): the kind and
 * up to 3 frames of its bundle, named through the map shipped beside it as the record is
 * written. No message, and nothing read from a log or stderr.
 */

/** The running bundle and the repo folder its map's sources are relative to. */
export interface DaemonBundle {
    file: string;
    mapHome: string;
}

export type CrashKind = Extract<ProblemRecord, { source: 'daemon' }>['kind'];

export function crashRecord(
    err: unknown,
    kind: CrashKind,
    bundle: DaemonBundle,
    say: (line: string) => void = line => console.error(line),
): ProblemRecord {
    const map = { file: `${bundle.file}.map`, home: bundle.mapHome };
    return {
        source: 'daemon',
        kind,
        frames: namedPositions(map, bundleFrames(err, bundle.file), say),
    };
}

/** Writes the crash down; a failure to (a bad map, a full disk) is said, and the crash goes on. */
export function recordCrash(
    log: ProblemLog,
    err: unknown,
    kind: CrashKind,
    bundle: DaemonBundle,
): void {
    try {
        log.add(crashRecord(err, kind, bundle));
    } catch (e) {
        /* Recovered: recording a crash must never throw while handling a crash, so the failure
         * to record is only logged */
        console.error('[gameslate] Could not record the crash:', e);
    }
}

/**
 * Records the daemon's uncaught exceptions and unhandled rejections, then exits with 1 as Node
 * would have (a listener stops Node from exiting by itself). Only `gameslate daemon` installs it:
 * a launch wrapper and the asset workers run the same bundle and must not write the daemon's log.
 */
export function recordCrashes(log: ProblemLog, bundle: DaemonBundle): void {
    process.on('uncaughtException', (err, origin) => {
        recordCrash(
            log,
            err,
            origin === 'unhandledRejection' ? 'unhandled-rejection' : 'uncaught-exception',
            bundle,
        );
        console.error('Fatal GameSlate error:', err);
        process.exit(1);
    });
}
