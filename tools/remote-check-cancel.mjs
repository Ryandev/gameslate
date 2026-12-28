/*
 * The PC's side of stopping a run (REMOTE-17 to 19; docs/remote-check.md): `gs-check cancel <run>`
 * ends one run by the pid and process start time that run recorded for itself, never by a name
 * or a pattern, and never another run's. The laptop's watchdog sends it when check-and-commit is
 * stopped there (`remote-check-watch.mjs`).
 */
import fs from 'node:fs';
import { procStartOf } from './wait-for-quiet.mjs';

/** The run records itself: its pid and when that process started (null where there is no /proc). */
export function recordRun(layout, { runId, pid, procStart }) {
    fs.mkdirSync(layout.pids, { recursive: true, mode: 0o700 });
    fs.writeFileSync(layout.pid(runId), JSON.stringify({ runId, pid, procStart }), { mode: 0o600 });
}

/** The run's record goes when it ends. */
export function forgetRun(layout, runId) {
    fs.rmSync(layout.pid(runId), { force: true });
    fs.rmSync(layout.lease(runId), { force: true });
}

/** Whether a cancel reached the PC before this run started. */
export function startMarked(layout, runId) {
    return fs.existsSync(layout.cancelled(runId));
}

function readRecord(layout, runId) {
    let text;
    try {
        text = fs.readFileSync(layout.pid(runId), 'utf8');
    } catch (e) {
        /* Recovered: no record is the expected state for a run that hasn't started or has ended */
        if (e?.code === 'ENOENT') return undefined;
        throw e;
    }
    const record = JSON.parse(text);
    const valid =
        record?.runId === runId &&
        Number.isInteger(record.pid) &&
        record.pid > 1 &&
        (record.procStart === null || typeof record.procStart === 'string');
    if (!valid) throw new Error(`the record of run ${runId} is malformed`);
    return record;
}

/**
 * Stops `runId`: `signalled` (SIGTERM sent to the run's own runner, which then stops the check's
 * process group as for a closed connection), `finished` (it has a result: nothing done),
 * `gone` (its record's process has ended, or isn't the one that wrote it: nothing signalled) or
 * `marked` (no record: the run hasn't started, so it is told not to). `deps` are the process
 * table's (`readStart(pid)`, `kill(pid, signal)`).
 */
export function cancelRun(layout, runId, deps = {}) {
    const readStart = deps.readStart ?? procStartOf;
    const kill = deps.kill ?? ((pid, signal) => process.kill(pid, signal));
    if (fs.existsSync(layout.result(runId))) return { kind: 'finished' };
    const signalIfOurs = record => {
        /* a pid proves nothing alone: it may now be another program's. No start time, no signal. */
        if (record.procStart === null || readStart(record.pid) !== record.procStart)
            return { kind: 'gone' };
        try {
            kill(record.pid, 'SIGTERM');
        } catch (e) {
            /* Recovered: it ended between the check and the signal, so there is nothing to stop */
            if (e?.code !== 'ESRCH') throw e;
            return { kind: 'gone' };
        }
        return { kind: 'signalled' };
    };
    const record = readRecord(layout, runId);
    if (record) return signalIfOurs(record);
    fs.mkdirSync(layout.pids, { recursive: true, mode: 0o700 });
    fs.writeFileSync(layout.cancelled(runId), '', { mode: 0o600 });
    /* the run may have recorded itself between our two looks: it reads the mark only after */
    const late = readRecord(layout, runId);
    return late ? signalIfOurs(late) : { kind: 'marked' };
}
