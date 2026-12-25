/*
 * The lease that ends a run whose laptop vanished (REMOTE-24 to 26; `docs/remote-check.md` (in the core repo)): the
 * laptop's watchdog sends `gs-check beat <run>` every BEAT_EVERY_MS, which touches the run's
 * lease file; a run whose lease went untouched for LEASE_TTL_MS counts as abandoned. A lease
 * never touched means no watchdog, and the run stays as it was.
 */
import fs from 'node:fs';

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

/** True when the lease exists and was last touched more than the ttl before `wallNow` (ms). */
export function leaseLapsed(layout, runId, wallNow, ttlMs = LEASE_TTL_MS) {
    let touched;
    try {
        touched = fs.statSync(layout.lease(runId)).mtimeMs;
    } catch (e) {
        /* Recovered: no lease is the expected state of a run whose watchdog never beat */
        if (e?.code === 'ENOENT') return false;
        throw e;
    }
    return wallNow - touched > ttlMs;
}

/**
 * `abandoned` that also turns true, for good, when the run's lease lapses; the log says so once.
 * `now` is the PC's wall clock, the one the lease file's time is on.
 */
export function withLease(abandoned, layout, runId, { log, now = Date.now }) {
    let lapsed = false;
    return () => {
        if (abandoned()) return true;
        if (!lapsed && leaseLapsed(layout, runId, now())) {
            lapsed = true;
            log('remote check: the laptop stopped sending its lease (gone?): stopping\n');
        }
        return lapsed;
    };
}
