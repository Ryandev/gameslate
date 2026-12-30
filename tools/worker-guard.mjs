#!/usr/bin/env node
/*
 * The guard `check-and-commit`'s worker starts: its blocking spawn can't catch a signal or watch
 * its parent, so this small process does. Once the supervisor is gone (a SIGKILL, which can't be
 * caught) it stops the worker's group (a worker the supervisor started detached leads one; else
 * the worker alone), and SIGKILLs what is left after `graceMs`, sooner ending itself once both
 * are gone. It ends by itself within one poll (GUARD_POLL_MS) of the worker's end (COMMIT-11).
 *
 *   node tools/worker-guard.mjs <supervisor-pid> <worker-pid> <grace-ms>
 *
 * It has a group of its own, so it outlives the worker's group and can see that group empty. It
 * never signals a pid that is no longer the worker: the worker's start time is read at the
 * guard's start (`/proc` on Linux, `ps -o lstart=` elsewhere) and compared again before the
 * signals, and the SIGKILL is sent only if the worker, or its group, is still there in that same
 * poll. A start time that can't be read leaves only that existence check.
 *
 * The same file is the core's `tools/worker-guard.mjs` and the plugin template's.
 */
import { spawn, spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { STOP_SIGNALS, outerGraceMs, pidExists, procStartOf } from './wait-for-quiet.mjs';

export const GUARD_POLL_MS = 250;
const ignore = () => {};

/** The start time of a process as text, null where it can't be read (GONE: none, on Linux). */
export function processStart(pid, platform = process.platform, run = spawnSync) {
    if (platform === 'linux') return procStartOf(pid, platform);
    const result = run('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' });
    const text =
        result.status === 0 && typeof result.stdout === 'string' ? result.stdout.trim() : '';
    return text === '' ? null : text;
}

export function runGuard(
    { supervisor, worker, graceMs },
    {
        kill = process.kill,
        pollMs = GUARD_POLL_MS,
        exit = process.exit,
        startOf = processStart,
        now = () => performance.now(),
        schedule = setInterval,
    } = {},
) {
    for (const sig of STOP_SIGNALS) process.on(sig, ignore);
    const workerStart = startOf(worker);
    const workerThere = () =>
        pidExists(worker, kill) && (workerStart === null || startOf(worker) === workerStart);
    /* a group outlives its leader, and its id can't be given to another process meanwhile */
    const groupThere = () => !pidExists(worker, kill) && pidExists(-worker, kill);
    const signalWorker = sig => {
        for (const target of [-worker, worker]) {
            try {
                kill(target, sig);
                return;
            } catch (e) {
                /* Recovered: no such group (the worker leads none) or process: try the next. */
                if (e?.code !== 'ESRCH') throw e;
            }
        }
    };
    let deadline = null;
    return schedule(() => {
        if (deadline === null) {
            if (!workerThere()) return exit(0);
            if (pidExists(supervisor, kill)) return undefined;
            deadline = now() + graceMs;
            signalWorker('SIGTERM');
            return undefined;
        }
        /* stopping: done as soon as nothing of it is left, and never a signal to a stranger */
        if (!workerThere() && !groupThere()) return exit(0);
        if (now() < deadline) return undefined;
        signalWorker('SIGKILL');
        return exit(0);
    }, pollMs);
}

/**
 * Starts that guard for the calling process; `supervisor` is its own parent at its start.
 * Returns the guard's pid, undefined where there is none.
 */
export function startGuard(supervisor, graceMs = outerGraceMs()) {
    if (process.platform === 'win32' || supervisor === 1) return undefined;
    const self = fileURLToPath(import.meta.url);
    const guard = spawn(
        process.execPath,
        [self, String(supervisor), String(process.pid), String(graceMs)],
        { stdio: 'ignore', detached: true },
    );
    guard.unref();
    return guard.pid;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [supervisor, worker, graceMs] = process.argv.slice(2).map(Number);
    runGuard({ supervisor, worker, graceMs });
}
