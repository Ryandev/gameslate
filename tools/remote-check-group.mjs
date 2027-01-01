/*
 * Runs one step of a remote check (yarn install, the check) as a process group of its own, so
 * the runner can pause it for a game, stop it when the laptop goes away or its budget runs out,
 * and signal nothing else.
 */
import { spawn } from 'node:child_process';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { silenceTracker } from './remote-check-silence.mjs';

export const GAME_POLL_MS = 5_000;
/* SIGTERM, then SIGKILL what's left this long after */
export const KILL_GRACE_MS = 10_000;
/* why a step ended when the laptop went, but for a lapsed lease ('lease') */
export const LAPTOP_CLOSED = 'the laptop closed the connection';

/* the status a shell gives a child ended by a signal */
const signalStatus = signal => 128 + (os.constants.signals[signal] ?? 0);

/**
 * Runs `command` in its own process group (`detached`), its output to `out(chunk)`. `watchFor`
 * makes a gameWatch from the group's signaller, ticked every poll; the budget counts only running
 * time. With `silenceMs`, a step that prints nothing for that much running time (a pause doesn't
 * count) is stopped with `ended: 'silence'`, with `onSilence(reported)` (the test files whose
 * reporter lines were seen) then returning the lines to say (REMOTE-29): the group is ended
 * first, and an error in naming the files is said as a line, the stop standing. `abandoned()` true (the laptop
 * went away) ends it: SIGCONT, SIGTERM, then SIGKILL. Resolves
 * to `{ status, signal, ended, wasPaused, pausedMs }`: a step that was ended never has status 0,
 * whatever its top process exited with.
 */
export function runGroup(
    command,
    { cwd, env, out, watchFor, abandoned, budgetMs, silenceMs, onSilence },
    deps = {},
) {
    const spawnChild = deps.spawn ?? spawn;
    const now = deps.now ?? (() => performance.now());
    const kill = deps.kill ?? ((pid, signal) => process.kill(pid, signal));
    return new Promise(resolve => {
        const child = spawnChild(command[0], command.slice(1), {
            cwd,
            env,
            detached: true,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let closed = false;
        const signalGroup = signal => {
            /* a group that has ended may have its id reused: never signal it again */
            if (closed) return;
            try {
                kill(-child.pid, signal);
            } catch (e) {
                /* Recovered: the group has already ended, so there is nothing left to signal */
                if (e?.code !== 'ESRCH') throw e;
            }
        };
        const watch = watchFor(signalGroup);
        const started = now();
        /* no limit given: never silent enough to stop */
        const silence = silenceTracker({ now, watch, limitMs: silenceMs ?? Infinity });
        const heard = chunk => {
            silence.heard(chunk);
            out(chunk);
        };
        let ending;
        let killTimer;
        const end = (why, recorded = why) => {
            if (ending) return;
            ending = recorded;
            out(`remote check: stopping the check: ${why}\n`);
            signalGroup('SIGCONT');
            signalGroup('SIGTERM');
            killTimer = setTimeout(() => signalGroup('SIGKILL'), deps.graceMs ?? KILL_GRACE_MS);
        };
        const timer = setInterval(() => {
            /* a group being stopped is left alone: a tick could SIGSTOP it again after SIGCONT */
            if (ending) return;
            if (abandoned())
                return abandoned.lapsed?.()
                    ? end('the laptop stopped sending its lease', 'lease')
                    : end(LAPTOP_CLOSED);
            watch.tick();
            if (now() - started - watch.pausedMs() > budgetMs)
                return end(`it ran past its ${Math.round(budgetMs / 1000)} s budget`);
            if (ending || silence.check().kind !== 'stop') return;
            /* the group ends first: naming the files may throw, and the check must not outlive it */
            end('no output', 'silence');
            try {
                for (const line of onSilence?.(silence.reported) ?? [])
                    out(`remote check: ${line}\n`);
            } catch (e) {
                /* Reported: said as a line of the run's log; the stop stands */
                out(`remote check: couldn't name the files: ${e.message}\n`);
            }
        }, deps.pollMs ?? GAME_POLL_MS);
        const finish = result => {
            closed = true;
            clearInterval(timer);
            clearTimeout(killTimer);
            resolve({ ...result, wasPaused: watch.wasPaused(), pausedMs: watch.pausedMs() });
        };
        child.stdout.on('data', heard);
        child.stderr.on('data', heard);
        child.on('error', e => {
            out(`remote check: couldn't start ${command[0]}: ${e.message}\n`);
            finish({ status: 1, signal: null, ended: ending });
        });
        child.on('close', (code, signal) => {
            const status = code ?? signalStatus(signal);
            finish({ status: ending && status === 0 ? 1 : status, signal, ended: ending });
        });
    });
}
