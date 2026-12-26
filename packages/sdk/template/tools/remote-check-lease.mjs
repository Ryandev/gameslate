/*
 * The lease that ends a run whose laptop vanished (REMOTE-24 to 26; `docs/remote-check.md` (in the core repo)): the
 * laptop's watchdog sends `gs-check beat <run>` every BEAT_EVERY_MS, which touches the run's
 * lease file; a run whose lease went untouched for LEASE_TTL_MS counts as abandoned. A lease
 * never touched means no watchdog, and the run stays as it was.
 */
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';

export const BEAT_EVERY_MS = 15_000;
/* six beats missed: a little more patience than the ssh keepalive's 60 s (SSH_OPTIONS) */
export const LEASE_TTL_MS = 90_000;

/** Touches the run's lease; `finished` (a run with a result keeps none) or `beat`. */
export function beatRun(layout, runId) {
    if (fs.existsSync(layout.result(runId))) return { kind: 'finished' };
    fs.mkdirSync(layout.pids, { recursive: true, mode: 0o700 });
    fs.writeFileSync(layout.lease(runId), '', { mode: 0o600 });
    const now = new Date();
    fs.utimesSync(layout.lease(runId), now, now);
    return { kind: 'beat' };
}

/**
 * `() => boolean`: true when the lease exists and its file time has not changed for `ttlMs`.
 * Time is counted on the monotonic clock from the poll that saw the file time last change, so a
 * step of the PC's wall clock (or a resume) never ends a healthy run; the file time is only
 * compared with itself. A lease first seen counts from that poll.
 */
export function leaseWatcher(
    layout,
    runId,
    { now = () => performance.now(), ttlMs = LEASE_TTL_MS } = {},
) {
    let seen;
    let changedAt = 0;
    return () => {
        let touched;
        try {
            touched = fs.statSync(layout.lease(runId)).mtimeMs;
        } catch (e) {
            /* Recovered: no lease is the expected state of a run whose watchdog never beat */
            if (e?.code === 'ENOENT') {
                seen = undefined;
                return false;
            }
            throw e;
        }
        if (touched !== seen) {
            seen = touched;
            changedAt = now();
            return false;
        }
        return now() - changedAt > ttlMs;
    };
}

/**
 * `abandoned` that also turns true, for good, when the run's lease lapses; the log says so once.
 * `.lapsed()` says whether it was the lease that ended the run (not a closed connection), which
 * the run's record keeps so the laptop can say so (REMOTE-27).
 */
export function withLease(abandoned, layout, runId, { log, now = () => performance.now() }) {
    let lapsed = false;
    const watch = leaseWatcher(layout, runId, { now });
    const check = () => {
        if (abandoned()) return true;
        if (!lapsed && watch()) {
            lapsed = true;
            log('remote check: the laptop stopped sending its lease (gone?): stopping\n');
        }
        return lapsed;
    };
    check.lapsed = () => lapsed;
    return check;
}
