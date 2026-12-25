/*
 * A remote check paused for a game gives the laptop's full-check marker back while it is paused
 * (REMOTE-20, REMOTE-21, #585). `yarn verify` holds the marker (wait-for-quiet.mjs) for the whole
 * run, so a check paused for an evening of play kept every other full check here waiting.
 *
 * The runner on the PC says "remote check: paused, <game> is running" and "remote check: resumed
 * after N s paused" in the log it streams back. `pauseRelease` reads those lines: on the first
 * "paused" it removes the marker of the holder above us (HOLDER_ENV), on "resumed" or when the
 * run ends it writes it back, stamped with the time it was taken again. It doesn't wait for a
 * quiet machine to take it again: the paused work is on the PC and carries on regardless, so
 * waiting would only stall the log.
 *
 * `runTee` runs a command and passes its output on line by line to `pauseRelease`;
 * `releasingSpawn` sends check-remote's streamed ssh through `remote-pause-tee.mjs`, which does
 * that, because the check's own spawn is synchronous and could not read the lines as they came.
 */
import { spawn } from 'node:child_process';
import { HOLDER_ENV, signalStatus } from './wait-for-quiet.mjs';

/* the runner's own words (remote-check-games.mjs); a test holds the two together */
export const PAUSED = /^remote (check|demo): paused, /;
export const RESUMED = /^remote (check|demo): resumed after /;

/**
 * `{ onLine(line), finish() }`: gives the holder's marker up on a "paused" line and takes it
 * again on "resumed" or `finish()`. Does nothing when no holder is above us or its marker isn't
 * there; the marker is written back only while its process is still live.
 */
export function pauseRelease({ env, markers, isLive, wallClock }) {
    let given;
    const holder = () => {
        const raw = env[HOLDER_ENV];
        if (raw === undefined) return undefined;
        const pid = Number(raw);
        if (!Number.isInteger(pid) || pid <= 0)
            throw new Error(`${HOLDER_ENV} is not a pid: ${raw}`);
        return pid;
    };
    const giveUp = () => {
        const pid = holder();
        const marker = markers.list().find(m => m.pid === pid);
        if (marker === undefined || !isLive(marker)) return;
        markers.remove(marker.pid);
        given = marker;
    };
    const takeAgain = () => {
        if (given === undefined) return;
        const marker = given;
        given = undefined;
        if (isLive(marker)) markers.write({ ...marker, startedAt: wallClock() });
    };
    return {
        onLine(line) {
            if (PAUSED.test(line)) {
                if (given === undefined) giveUp();
            } else if (RESUMED.test(line)) takeAgain();
        },
        finish: takeAgain,
    };
}

/**
 * Runs `command`, writing its output through `out` as it comes and each whole line to
 * `release.onLine`; `release.finish()` when it ends. Resolves to its exit status (a signal's, as
 * a shell gives it; 1 when it couldn't start).
 */
export function runTee({ command, spawnChild = spawn, out, release }) {
    return new Promise(resolve => {
        const child = spawnChild(command[0], command.slice(1), {
            stdio: ['inherit', 'pipe', 'inherit'],
        });
        let pending = '';
        child.stdout.on('data', chunk => {
            const text = String(chunk);
            out(text);
            const lines = (pending + text).split('\n');
            pending = lines.pop() ?? '';
            for (const line of lines) release.onLine(line);
        });
        const done = status => {
            if (pending !== '') release.onLine(pending);
            release.finish();
            resolve(status);
        };
        child.on('error', e => {
            console.error(`remote-pause-tee: couldn't start ${command[0]}: ${e.message}`);
            done(1);
        });
        /* `close`, not `exit`: it waits for the output to end, so the last lines still arrive */
        child.on('close', (code, signal) => done(code ?? signalStatus(signal)));
    });
}

/**
 * A `spawnSync` that runs an ssh whose output goes to ours (the runner's streamed log) through
 * the helper script at `helper`, and anything else as it was.
 */
export function releasingSpawn(spawnSync, helper) {
    return (cmd, args, options) =>
        cmd === 'ssh' && options?.stdio?.[1] === 'inherit'
            ? spawnSync(process.execPath, [helper, cmd, ...args], options)
            : spawnSync(cmd, args, options);
}
