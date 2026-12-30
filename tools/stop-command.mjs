/*
 * Stopping a command a tool started (COMMIT-04, COMMIT-08): the signals, the grace and the
 * escalation, and finding what a command with no group of its own started. Used by
 * `wait-for-quiet.mjs`; the same file is the core's `tools/stop-command.mjs` and the plugin
 * template's.
 */
import { spawnSync } from 'node:child_process';

/** Every process below `root` in `table` (`{ pid, ppid }` rows), deepest first. */
export function descendantsOf(root, table) {
    const kids = new Map();
    for (const { pid, ppid } of table) kids.set(ppid, [...(kids.get(ppid) ?? []), pid]);
    const seen = new Set([root]);
    const out = [];
    const walk = pid => {
        for (const kid of kids.get(pid) ?? []) {
            if (seen.has(kid)) continue;
            seen.add(kid);
            walk(kid);
            out.push(kid);
        }
    };
    walk(root);
    return out;
}

/** Every process as `{ pid, ppid }` from `ps`; null when `ps` can't be read. */
export function processTable(run = spawnSync) {
    const result = run('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' });
    if (result.status !== 0 || typeof result.stdout !== 'string') return null;
    return result.stdout
        .split('\n')
        .map(line => line.trim().split(/\s+/).map(Number))
        .filter(([pid, ppid]) => Number.isInteger(pid) && Number.isInteger(ppid))
        .map(([pid, ppid]) => ({ pid, ppid }));
}

/*
 * What stopping a command takes (runGrouped's options say how): the signal to its group, or to it
 * alone without one, the grace timer and the escalation. `state` says whether a stop began and
 * whether it was escalated to SIGKILL.
 */
export function makeStopper({ child, byGroup, kill, platform, name, ...how }) {
    const signalChild = sig => {
        try {
            if (byGroup) kill(-child.pid, sig);
            else child.kill(sig);
        } catch (e) {
            /* Recovered: ESRCH means nothing of it is left to signal, which is what a stop wants. */
            if (e?.code !== 'ESRCH') throw e;
        }
    };
    /* no group to kill: what the command started is found by `ps`, before it dies */
    const killDescendants = () => {
        const table = how.listProcesses();
        if (table === null) {
            console.error(`wait-for-quiet: couldn't list processes: only ${name} is killed`);
            return;
        }
        for (const pid of descendantsOf(child.pid, table)) {
            try {
                kill(pid, 'SIGKILL');
            } catch (e) {
                /* Recovered: ESRCH means it has already ended, which is what is wanted. */
                if (e?.code !== 'ESRCH') throw e;
            }
        }
    };
    const state = { stopped: null, escalated: false };
    let forwarded = false;
    let timer;
    const escalate = () => {
        if (state.escalated) return;
        state.escalated = true;
        clearTimeout(timer);
        if (!byGroup && platform !== 'win32' && child.pid !== undefined) killDescendants();
        signalChild('SIGKILL');
    };
    const stop = sig => {
        if (state.stopped) {
            /* a second stop signal: whoever sent it is waiting. A layer above another passes it
               down once, so the one below escalates itself, and kills after a short delay */
            if (how.forwardSecondStop && byGroup && !forwarded && !state.escalated) {
                forwarded = true;
                signalChild(sig);
                clearTimeout(timer);
                timer = setTimeout(escalate, how.secondKillMs);
                return;
            }
            escalate();
            return;
        }
        state.stopped = sig;
        /* at a terminal the command had this Ctrl-C from it already */
        if (!(how.interactive && sig === 'SIGINT')) signalChild(sig);
        timer = setTimeout(escalate, how.graceMs);
    };
    return { state, stop, cancelTimer: () => clearTimeout(timer) };
}
