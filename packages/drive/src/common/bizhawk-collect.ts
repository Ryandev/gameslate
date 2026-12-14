import fs from 'node:fs';
import path from 'node:path';
import {
    type BizhawkConsole,
    type BizhawkHost,
    cleanupRun,
    errorText,
    fileFinishedRun,
    keepTaken,
    logNameFor,
    settleAfterFailure,
} from './bizhawk-run.js';
import { findRunRecord, sizeOf } from './run-files.js';

/* the run's copies of someone else's movie and the player's game (startRun) */
const RUN_INPUT = /^(movie\.bk2|rom\..*|resume\.state)$/;

/**
 * Files the snapshots of a run the command stopped watching (`--collect <id>`), where and under
 * the log name the run itself would have. A run that hasn't finished keeps the snapshots taken
 * so far, as a stopped run does, and fails.
 */
export async function collectBizhawkMovie(opts: {
    host: BizhawkHost;
    console: BizhawkConsole;
    runId: string;
    snapshotDir: string;
    /** what the command line asked for: it must be what the run was started with */
    resumeFrom?: number;
}): Promise<Map<number, string>> {
    const { host, runId, snapshotDir } = opts;
    const outDir = path.join(host.gameslateDir(), 'runs', runId);
    const record = await findRunRecord(host, outDir);
    if (!record)
        throw new Error(
            `no BizHawk run ${runId} to collect (no run.json in ${host.windowsPath(outDir)})`,
        );
    if (record.snapshotDir !== snapshotDir)
        throw new Error(
            `BizHawk run ${runId} is for ${record.snapshotDir}, not this movie and ROM's ${snapshotDir}`,
        );
    /* a resumed run's log goes beside the full run's, never over it */
    if (opts.resumeFrom !== undefined && opts.resumeFrom !== record.resumeFrom)
        throw new Error(
            `BizHawk run ${runId} ${record.resumeFrom === undefined ? 'played from the start' : `resumed at ${record.resumeFrom}`}, not --resume ${opts.resumeFrom}`,
        );
    const filing = { outDir, snapshotDir, logName: logNameFor(record.resumeFrom) };
    /* a remote BizHawk's outputs, as far as it has written them */
    host.remote?.pull(outDir);
    const done = (await sizeOf(host, path.join(outDir, 'done.txt'))) !== undefined;
    try {
        if (!done) {
            const kept = await keepTaken(host, opts.console, filing);
            throw new Error(
                `BizHawk run ${runId} hasn't finished (no done.txt in ${host.windowsPath(outDir)}): if it still plays, collect again once it is done${kept}`,
            );
        }
        const snapshots = await fileFinishedRun(host, opts.console, filing);
        /* filed first: Windows locks the ROM copy until BizHawk has exited (EACCES, 2026-12-03), and
         * cleanupRun waits for that */
        const inputs = fs.readdirSync(outDir).filter(f => RUN_INPUT.test(f));
        await cleanupRun(
            host,
            { pid: record.pid, outDir },
            inputs.map(f => path.join(outDir, f)),
            true,
        );
        await opts.console.settleRunFiles?.(host, outDir, true);
        return snapshots;
    } catch (e) {
        /* the run's own files (a dump the script wrote) go even when filing fails: a script
         * error, a frame that wouldn't file */
        const note = await settleAfterFailure(host, opts.console, outDir, done);
        if (note === '') throw e;
        throw new Error(`${errorText(e)}${note}`, { cause: e });
    }
}
