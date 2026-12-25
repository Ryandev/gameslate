#!/usr/bin/env node
/*
 * The laptop's watchdog for a remote run (REMOTE-17; `docs/remote-check.md` (in the core repo)): started, in a process
 * group of its own, before the PC's `run`, with a pipe from the check-and-commit that started it.
 * That process writes `done` and closes the pipe when the run has ended; a pipe that closes
 * without it means check-and-commit was stopped (Ctrl-C, a signal, kill -9, a crash), and this
 * tells the PC to stop that run (`gs-check cancel <run>`), so the run gives its slot back at once.
 * A watchdog, not a signal handler, because the check runs under `spawnSync`, which no handler
 * here can interrupt, and a handler can't see SIGKILL.
 *
 * The same file is the core's `tools/remote-check-watch.mjs` and the plugin template's.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SSH_OPTIONS } from './remote-check.mjs';

export const CANCEL_TIMEOUT_MS = 30_000;
const RUN_ID = /^[0-9a-f]{16}$/;

/**
 * Calls `cancel()` once when `stdin` ends or breaks without having carried `done`. Resolves when
 * the pipe has closed, whichever way.
 */
export function watchForStop(stdin, cancel) {
    return new Promise(resolve => {
        let heard = '';
        let finished = false;
        stdin.on('data', chunk => {
            heard += String(chunk);
        });
        const settle = () => {
            if (finished) return;
            finished = true;
            if (!/\bdone\b/.test(heard)) cancel();
            resolve();
        };
        stdin.on('end', settle);
        /* Reported: a broken pipe is a stop like a closed one, and the cancel says so to the PC */
        stdin.on('error', settle);
        stdin.on('close', settle);
    });
}

/** `ssh <pc> <runner> cancel <run>`, once, with a time limit; its status for the log. */
export function sendCancel(pc, runner, runId, spawn = spawnSync) {
    const r = spawn('ssh', [...SSH_OPTIONS, pc, runner, 'cancel', runId], {
        stdio: 'ignore',
        timeout: CANCEL_TIMEOUT_MS,
    });
    return r.status;
}

async function main([pc, runner, runId]) {
    if (!pc || !runner || !RUN_ID.test(runId ?? '')) process.exit(2);
    await watchForStop(process.stdin, () => sendCancel(pc, runner, runId));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
