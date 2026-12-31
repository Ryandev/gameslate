#!/usr/bin/env node
/*
 * Waits until the machine is quiet enough for a full check, then runs it: the 1-minute load
 * average below a ceiling (16, `unattended-work.md` (in the core repo)), and no other full check
 * running anywhere on the machine. A running check is known by the marker file it holds, live
 * only while its own process is; nothing here scans `ps`, so it can never match itself. Why: on
 * 2026-12-18 an agent's own wait loop stalled for 80 minutes on a `pgrep -f` that matched its
 * own command line.
 *
 *   node tools/wait-for-quiet.mjs [--max-load <n>] [--timeout-min <n>] [-- <command> <arg>...]
 *
 * With a command, it holds a marker while the command runs and passes the command its exit
 * status; `--no-wait` among the command's arguments is taken out and skips the wait (the marker
 * is still held). The children of a holder inherit HOLDER_ENV and neither wait nor hold:
 * `check-and-commit` runs `yarn run check`, and `release-plugins` runs `yarn ui:demo`.
 *
 * The markers sit in one folder per user for the whole machine, not in a repo's `.harness`:
 * every worktree and plugin repo loads the same memory. Not `os.tmpdir()` on Linux, which
 * follows TMPDIR, and agents' shells set it differently; not XDG_RUNTIME_DIR, which on this WSL
 * names a folder that doesn't exist (2026-12-19).
 *
 * The same file is the core's `tools/wait-for-quiet.mjs` and the plugin template's, so a plugin
 * repo's check and the core's hold the same markers and wait for each other; the template test
 * fails when they differ.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

export const DEFAULT_MAX_LOAD = 16;
export const DEFAULT_TIMEOUT_MIN = 120;
export const POLL_MS = 15_000;
/* a reason unchanged this long is printed again, so a long wait shows it's alive */
export const REPEAT_MS = 5 * 60_000;
export const HOLDER_ENV = 'MABEL_QUIET_HOLDER';
export const NO_WAIT = '--no-wait';
export const QUIET_DIR_ENV = 'MABEL_QUIET_DIR';

/** The machine-wide marker folder for this user. */
export function markerDir(platform = process.platform, uid = process.getuid?.()) {
    if (platform === 'win32') return path.join(os.tmpdir(), 'mabel-full-checks');
    return `/tmp/mabel-full-checks-${uid}`;
}

/**
 * Makes the marker folder, or checks the one there: a folder of our own that only we can write,
 * not a link. `/tmp` is shared, so a folder another user made could feed us markers.
 */
export function ensureMarkerDir(dir, uid = process.getuid?.()) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(dir);
    if (!st.isDirectory()) throw new Error(`${dir} is not a folder: remove it`);
    /* nobody else may read either: the markers hold command lines and folders */
    if (uid !== undefined && (st.uid !== uid || (st.mode & 0o077) !== 0))
        throw new Error(`${dir} isn't this user's own private folder: remove it`);
}

/**
 * /proc/<pid>/stat's 22nd field, the process's start time: a recycled pid has another. Null
 * where there is no /proc (Windows, macOS: the pid alone decides there), GONE when the process
 * has ended; anything else unreadable throws.
 */
export const GONE = 'gone';
export function procStartOf(pid, platform = process.platform) {
    if (platform !== 'linux') return null;
    let stat;
    try {
        stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    } catch (e) {
        if (e?.code === 'ENOENT' || e?.code === 'ESRCH') return GONE;
        throw e;
    }
    /* the command name (field 2) may hold spaces and brackets: count from its closing one */
    const start = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
    if (!start || !/^\d+$/.test(start)) throw new Error(`/proc/${pid}/stat has no start time`);
    return start;
}

/** Whether a process with this pid exists (EPERM: it does, as another user's). */
export function pidExists(pid, kill = process.kill) {
    try {
        kill(pid, 0);
        return true;
    } catch (e) {
        if (e?.code === 'ESRCH') return false;
        if (e?.code === 'EPERM') return true;
        throw e;
    }
}

/** Whether a marker's process is still the one that wrote it. */
export function markerIsLive(marker, { exists = pidExists, startOf = procStartOf } = {}) {
    if (!exists(marker.pid)) return false;
    return marker.procStart === null || startOf(marker.pid) === marker.procStart;
}

/**
 * A marker as read from its file, checked: the pid is the file's own number (it names files
 * to remove), and every field has its type. Throws, naming the file, on anything else.
 */
export function parseMarker(name, text) {
    const bad = why =>
        new Error(`wait-for-quiet: marker ${name} ${why}; remove it if no check is running`);
    let m;
    try {
        m = JSON.parse(text);
    } catch {
        throw bad('is not JSON');
    }
    const ok =
        m !== null &&
        typeof m === 'object' &&
        Number.isInteger(m.pid) &&
        `${m.pid}.json` === name &&
        (m.procStart === null || typeof m.procStart === 'string') &&
        Number.isFinite(m.startedAt) &&
        typeof m.command === 'string' &&
        typeof m.cwd === 'string';
    if (!ok) throw bad('has the wrong shape');
    const { pid, procStart, startedAt, command, cwd } = m;
    return { pid, procStart, startedAt, command, cwd };
}

/**
 * The markers in `dir`, each read once. One unreadable throws: a live check's marker passed over
 * would start a second check beside it.
 */
export function readMarkers(dir) {
    const markers = [];
    for (const name of fs.readdirSync(dir)) {
        if (!/^\d+\.json$/.test(name)) continue;
        let text;
        try {
            text = fs.readFileSync(path.join(dir, name), 'utf8');
        } catch (e) {
            /* removed between the listing and the read: its check has just ended */
            if (e?.code === 'ENOENT') continue;
            throw e;
        }
        markers.push(parseMarker(name, text));
    }
    return markers;
}

/** The marker files on disk, as `waitForQuiet` uses them. */
export function fileMarkers(dir) {
    return {
        list: () => readMarkers(dir),
        /* whole or not at all: a half-written marker would read as unreadable and be passed over */
        write: marker => {
            const tmp = path.join(dir, `${marker.pid}.json.tmp`);
            fs.writeFileSync(tmp, JSON.stringify(marker));
            fs.renameSync(tmp, path.join(dir, `${marker.pid}.json`));
        },
        remove: pid => fs.rmSync(path.join(dir, `${pid}.json`), { force: true }),
    };
}

const describeMarker = m =>
    `a full check is running: pid ${m.pid}, "${m.command}" in ${m.cwd}, ` +
    `since ${new Date(m.startedAt).toTimeString().slice(0, 5)}`;

/** Why it isn't quiet now: empty when it is. */
export function busyReasons({ load, others, maxLoad }) {
    /* null: not measured (Windows has no load average); the markers still count */
    const reasons =
        load !== null && load >= maxLoad ? [`load average ${load.toFixed(1)} >= ${maxLoad}`] : [];
    return [...reasons, ...others.map(describeMarker)];
}

/*
 * earlier claim first; the pid settles a tie, so two claimants agree on who goes. A marker's
 * `startedAt` is when it was claimed (written), not when its process began: one that began
 * waiting earlier must not join a check that claimed, and started, before it wrote.
 */
const claimedBefore = (a, b) =>
    a.startedAt < b.startedAt || (a.startedAt === b.startedAt && a.pid < b.pid);

/**
 * The live markers other than `self`'s, dead ones removed on the way: a check killed with
 * SIGKILL leaves its file behind.
 */
function liveOthers(deps, selfPid) {
    const live = [];
    for (const m of deps.markers.list()) {
        if (m.pid === selfPid) continue;
        if (deps.isLive(m)) live.push(m);
        else deps.markers.remove(m.pid);
    }
    return live;
}

/**
 * Waits until quiet, then claims: writes `self` and looks again, so two waiters that saw quiet
 * together don't both start; the later claim withdraws and waits on. Returns once `self` is
 * held; throws, naming why it waited, when `timeoutMs` passes first. `now` is a monotonic
 * clock (ms) and `sleep` waits on it; `wallClock` (ms) stamps the claim, which other
 * processes compare.
 */
export async function waitForQuiet(self, { maxLoad, timeoutMs }, deps) {
    const start = deps.now();
    let said = '';
    let saidAt = -Infinity;
    for (;;) {
        deps.guardParent?.();
        const others = liveOthers(deps, self.pid);
        const reasons = busyReasons({ load: deps.loadAverage(), others, maxLoad });
        if (reasons.length === 0) {
            const claim = { ...self, startedAt: deps.wallClock() };
            deps.markers.write(claim);
            const ahead = liveOthers(deps, self.pid).filter(m => claimedBefore(m, claim));
            if (ahead.length === 0) {
                /* the last look before the command starts */
                deps.guardParent?.();
                return;
            }
            deps.markers.remove(self.pid);
            reasons.push(...ahead.map(describeMarker));
        }
        const waited = deps.now() - start;
        if (waited >= timeoutMs)
            throw new Error(
                `wait-for-quiet: still busy after ${Math.round(waited / 1000)} s: ${reasons.join('; ')}`,
            );
        const text = reasons.join('; ');
        if (text !== said || deps.now() - saidAt >= REPEAT_MS) {
            deps.log(`wait-for-quiet: waiting (${Math.round(waited / 1000)} s so far): ${text}`);
            said = text;
            saidAt = deps.now();
        }
        await deps.sleep(Math.min(POLL_MS, timeoutMs - waited));
    }
}

/**
 * Throws once the process that started us has gone: a stopped check's waiter would otherwise
 * run a whole check nobody reads (#1207, COMMIT-04). `parentPid` is the one at our start.
 */
export function parentGuard(parentPid, currentPpid = () => process.ppid, exists = pidExists) {
    return () => {
        if (currentPpid() !== parentPid || !exists(parentPid))
            throw new Error(
                `wait-for-quiet: the process that started it (pid ${parentPid}) has gone; not starting the command`,
            );
    };
}

/** Whether a holder above us (HOLDER_ENV) is still running: then we neither wait nor hold. */
export function heldAbove(env, markers, isLive) {
    const raw = env[HOLDER_ENV];
    if (raw === undefined) return false;
    const pid = Number(raw);
    /* only this tool sets it, to a pid */
    if (!Number.isInteger(pid) || pid <= 0) throw new Error(`${HOLDER_ENV} is not a pid: ${raw}`);
    return markers.list().some(m => m.pid === pid && isLive(m));
}

/** `[--max-load n] [--timeout-min n] [-- command...]`; the problem as a string. */
export function parseArgs(argv) {
    const opts = {
        maxLoad: DEFAULT_MAX_LOAD,
        timeoutMin: DEFAULT_TIMEOUT_MIN,
        wait: true,
        command: [],
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--') {
            const rest = argv.slice(i + 1);
            if (rest.includes(NO_WAIT)) opts.wait = false;
            opts.command = rest.filter(a => a !== NO_WAIT);
            break;
        }
        if (arg === NO_WAIT) opts.wait = false;
        else if (arg === '--max-load' || arg === '--timeout-min') {
            const n = Number(argv[++i]);
            if (!(n > 0)) return `${arg} takes a positive number`;
            opts[arg === '--max-load' ? 'maxLoad' : 'timeoutMin'] = n;
        } else
            return `unknown option ${arg}: wait-for-quiet [--max-load n] [--timeout-min n] [-- command...]`;
    }
    return opts;
}

/* the exit status a shell gives a child ended by a signal (137 for an OOM kill's SIGKILL) */
export const signalStatus = signal => 128 + (os.constants.signals[signal] ?? 0);
/*
 * Passed on to the command. SIGINT isn't: Ctrl-C already reaches the whole process group, and a
 * second one makes yarn, vitest and playwright quit without their cleanup. It is still caught,
 * so we outlive the command and pass on its status.
 */
const FORWARDED = ['SIGHUP', 'SIGTERM'];
const ignore = () => {};

/**
 * Runs `command` with HOLDER_ENV set to `holder` (the pid whose marker covers it: ours, or the
 * one above us we pass through for), passing on our signals; resolves to its status.
 */
export function runHolding(command, holder = process.pid, spawnChild = spawn) {
    return new Promise(resolve => {
        const child = spawnChild(command[0], command.slice(1), {
            stdio: 'inherit',
            env: { ...process.env, [HOLDER_ENV]: String(holder) },
        });
        const forward = sig => child.kill(sig);
        for (const sig of FORWARDED) process.on(sig, forward);
        process.on('SIGINT', ignore);
        const done = status => {
            for (const sig of FORWARDED) process.off(sig, forward);
            process.off('SIGINT', ignore);
            resolve(status);
        };
        child.on('error', e => {
            console.error(`wait-for-quiet: couldn't start ${command[0]}: ${e.message}`);
            done(1);
        });
        child.on('exit', (code, signal) => done(code ?? signalStatus(signal)));
    });
}

async function main(argv) {
    const opts = parseArgs(argv);
    if (typeof opts === 'string') {
        console.error(opts);
        process.exit(2);
    }
    /* QUIET_DIR_ENV: tests' own folder, so they never see or leave the machine's markers */
    const dir = process.env[QUIET_DIR_ENV] || markerDir();
    ensureMarkerDir(dir);
    const markers = fileMarkers(dir);
    const isLive = m => markerIsLive(m);
    /* a holder above covers us: no wait, no marker, and our command is still its */
    if (heldAbove(process.env, markers, isLive)) {
        if (!opts.command.length) return;
        process.exit(await runHolding(opts.command, Number(process.env[HOLDER_ENV])));
    }
    const self = {
        pid: process.pid,
        procStart: procStartOf(process.pid),
        startedAt: Date.now(),
        command: opts.command.join(' ') || 'wait-for-quiet',
        cwd: process.cwd(),
    };
    process.on('exit', () => markers.remove(self.pid));
    /* not waiting, it still holds, so the checks that do wait see it */
    if (!opts.wait) markers.write(self);
    else
        await waitForQuiet(
            self,
            { maxLoad: opts.maxLoad, timeoutMs: opts.timeoutMin * 60_000 },
            {
                now: () => performance.now(),
                wallClock: () => Date.now(),
                sleep: ms => new Promise(r => setTimeout(r, ms)),
                loadAverage: () => (process.platform === 'win32' ? null : os.loadavg()[0]),
                markers,
                isLive,
                log: line => console.error(line),
                guardParent: parentGuard(process.ppid),
            },
        );
    if (!opts.command.length) return;
    process.exit(await runHolding(opts.command));
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    main(process.argv.slice(2)).catch(e => {
        console.error(e.message ?? e);
        process.exit(1);
    });
