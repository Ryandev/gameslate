#!/usr/bin/env node
/*
 * The gaming PC's side of `check-and-commit --remote` (docs/remote-check.md): runs a repo's full
 * check on a tree the laptop pushed, so agents' checks stop queueing on the laptop. Installed in
 * `~/gameslate-runner/lib/` by `yarn runner:setup`, and run there through `bin/gs-check`:
 *
 *   gs-check ping                       the runner starts and its sandbox holds (a probe): "ready"
 *   gs-check prepare <repo>                                  the repo's mirror exists: "ready"
 *   gs-check run <repo> <run> <base> <commit> <tree> <paths> check <commit>'s tree on <base>
 *   gs-check result <run>                                    the run's result, as JSON
 *
 * Every argument is checked against a pattern before use (they come through ssh's shell).
 * The check runs with HEAD at <base> and the index and files at <commit>'s tree, as it would on
 * the laptop before the commit, in a sandbox that sees none of the player's files or processes
 * (`remote-check-sandbox.mjs`). Games come first (`remote-check-games.mjs`), and at most three
 * checks run at once (`remote-check-slots.mjs`).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { findGame, findHeadlessGame, gameWatch, listProcesses } from './remote-check-games.mjs';
import { GAME_POLL_MS, runGroup } from './remote-check-group.mjs';
import { checkEnv, probeSandbox, sandboxed } from './remote-check-sandbox.mjs';
import { claimSlot, liveSlots } from './remote-check-slots.mjs';
import { mtimeOf, prepareWorkdir, removeWorkdir, resetWorkdir } from './remote-check-workdir.mjs';
import { ensureMarkerDir, fileMarkers, markerIsLive, procStartOf } from './wait-for-quiet.mjs';

/* running time, pauses left out: a core check took about 2 min on the PC (2026-12-23) */
export const CHECK_BUDGET_MS = 2 * 60 * 60_000;
export const KEEP_RESULTS_MS = 7 * 24 * 60 * 60_000;
/* a run folder no live slot holds is an orphan only once it's this old: a runner that has just
 * claimed may be making its folder between another's two reads (the correctness review) */
export const ORPHAN_AGE_MS = 10 * 60_000;
/* ssh exits 255 when its connection fails, so a check's own 255 is passed on as 254 */
export const LOST_CONNECTION_STATUS = 255;
/* `--no-wait`: the runner already limits the PC's checks; the repo's wait-for-quiet takes it out */
export const CHECK_COMMAND = ['yarn', 'run', 'check', '--no-wait'];

const OBJECT_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const RUN_ID = /^[0-9a-f]{16}$/;
const REPO = /^[a-z0-9][a-z0-9-]{0,63}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const USAGE =
    'usage: gs-check ping | prepare <repo> | run <repo> <run> <base> <commit> <tree> <paths> | result <run>';

/** The command, its arguments checked; the problem as a string. */
export function parseRunnerArgs(argv) {
    const [kind, ...rest] = argv;
    const bad = (what, value) => `${what} ${JSON.stringify(value)} is malformed`;
    if (kind === 'ping' && rest.length === 0) return { kind };
    if (kind === 'prepare' && rest.length === 1)
        return REPO.test(rest[0]) ? { kind, repo: rest[0] } : bad('repo', rest[0]);
    if (kind === 'result' && rest.length === 1)
        return RUN_ID.test(rest[0]) ? { kind, runId: rest[0] } : bad('run', rest[0]);
    if (kind !== 'run' || rest.length !== 6) return USAGE;
    return parseRun(rest, bad);
}

function parseRun([repo, runId, base, commit, tree, paths], bad) {
    if (!REPO.test(repo)) return bad('repo', repo);
    if (!RUN_ID.test(runId)) return bad('run', runId);
    for (const [what, id] of [
        ['base', base],
        ['commit', commit],
        ['tree', tree],
    ])
        if (!OBJECT_ID.test(id)) return bad(what, id);
    if (!BASE64.test(paths)) return bad('paths', paths);
    const commitPaths = Buffer.from(paths, 'base64').toString('utf8');
    return { kind: 'run', repo, runId, base, commit, tree, commitPaths };
}

/** Where everything lives under the runner's folder (`~/gameslate-runner`). */
export function runnerLayout(root) {
    const at = (...parts) => path.join(root, ...parts);
    return {
        root,
        node: at('node', 'bin'),
        shims: at('shims'),
        corepack: at('corepack'),
        yarnGlobal: at('yarn-global'),
        gitconfig: at('gitconfig'),
        mirror: repo => at('repos', `${repo}.git`),
        runs: at('runs'),
        run: runId => at('runs', runId),
        homes: at('homes'),
        home: runId => at('homes', runId),
        /*
         * not under the run's HOME, whose paths some messages shorten to ~, nor in a folder
         * named tmp: the demo engine's check reads any "/tmp/" in a path as a stray build path
         * (both failed the first runs, 2026-12-23)
         */
        tmps: at('temp'),
        tmp: runId => at('temp', runId),
        cache: repo => at('cache', repo),
        headless: path.join(os.homedir(), '.cache', 'gameslate', 'headless'),
        slots: at('slots'),
        result: runId => at('results', `${runId}.json`),
        results: at('results'),
        log: runId => at('logs', `${runId}.log`),
        logs: at('logs'),
    };
}

/** The bare mirror the laptop pushes to, made when missing. */
export function prepareMirror(layout, repo) {
    const mirror = layout.mirror(repo);
    if (fs.existsSync(path.join(mirror, 'HEAD'))) return;
    fs.mkdirSync(mirror, { recursive: true });
    const r = spawnSync('git', ['init', '--quiet', '--bare', mirror], {
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    if (r.status !== 0) throw new Error(`git init --bare ${mirror} exited ${r.status ?? r.error}`);
}

/** Makes the run's home and temp folders. */
function makeHome(env) {
    for (const dir of [env.HOME, env.TMPDIR, env.XDG_CONFIG_HOME, env.XDG_CACHE_HOME])
        fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(env.XDG_RUNTIME_DIR, { recursive: true, mode: 0o700 });
}

/** What the runner wrote for a run (`result`): undefined when there is none. */
export function readResult(layout, runId) {
    const file = layout.result(runId);
    if (!fs.existsSync(file)) return undefined;
    return fs.readFileSync(file, 'utf8');
}

/** Removes the files in `dirs` older than KEEP_RESULTS_MS; `wallNow` is the time of day, ms. */
export function pruneOld(dirs, wallNow) {
    for (const dir of dirs)
        for (const name of fs.readdirSync(dir)) {
            const at = mtimeOf(path.join(dir, name));
            if (at !== undefined && wallNow - at > KEEP_RESULTS_MS)
                fs.rmSync(path.join(dir, name), { recursive: true, force: true });
        }
}

/**
 * Removes the run folders, homes and temp folders a runner that died left: those of no live
 * run (`isLive(runId)`, asked again for each) and older than ORPHAN_AGE_MS.
 */
export function removeOrphans(layout, isLive, wallNow) {
    for (const parent of [layout.runs, layout.homes, layout.tmps])
        for (const name of fs.readdirSync(parent)) {
            const at = mtimeOf(path.join(parent, name));
            if (at === undefined || wallNow - at <= ORPHAN_AGE_MS || isLive(name)) continue;
            fs.rmSync(path.join(parent, name), { recursive: true, force: true });
        }
}

/* the run's own slot marker, and the runners now on the PC (their checks' processes aren't games) */
function slotsFor(layout, args) {
    ensureMarkerDir(layout.slots);
    const markers = fileMarkers(layout.slots);
    const isLive = m => markerIsLive(m);
    const self = {
        pid: process.pid,
        procStart: procStartOf(process.pid),
        startedAt: Date.now(),
        command: `gs-check run ${args.repo} ${args.runId}`,
        cwd: layout.run(args.runId),
    };
    const live = () => liveSlots({ markers, isLive });
    return { self, markers, isLive, live };
}

/** Waits while a game runs on the PC; false when the laptop went away first. */
export async function waitForNoGame({ gameNow, sleep, say, abandoned }) {
    for (let polls = 0; ; polls++) {
        const game = gameNow();
        if (game === undefined) return true;
        if (abandoned()) return false;
        /* said again each minute: a write to a closed channel tells the runner its laptop went */
        if (polls % SAY_EVERY_POLLS === 0)
            say(`remote check: waiting, ${game} is running on the PC`);
        await sleep(GAME_POLL_MS);
    }
}
const SAY_EVERY_POLLS = 60_000 / GAME_POLL_MS;

/**
 * The repo's check through `step`; one that failed after a pause for a game runs once more, on
 * the files of the commit sent again (`reset` puts them back, or says why it can't). Resolves to
 * every attempt, the last one deciding.
 */
export async function checkOnceMoreAfterPause(step, { say, abandoned, reset }) {
    const first = await step(CHECK_COMMAND);
    /* a pause can run a test past its timeout, so the failure may be the pause's */
    if (first.status === 0 || !first.wasPaused || abandoned()) return [first];
    const notReset = reset();
    if (notReset !== undefined) {
        say(`remote check: it failed after a pause, and can't run again: ${notReset}`);
        return [first];
    }
    say('remote check: it failed after a pause for a game, which can time tests out: once more');
    return [first, await step(CHECK_COMMAND)];
}

/** Waits for no game and a free slot, then for no game again; false when the laptop went away. */
async function waitForTurn(slots, gameNow, io) {
    const noGame = () => waitForNoGame({ gameNow, sleep, say: io.say, abandoned: io.abandoned });
    if (!(await noGame())) return false;
    const { self, markers, isLive } = slots;
    const deps = { markers, isLive, wallClock: () => Date.now(), sleep, log: io.say };
    if (!(await claimSlot(self, { ...deps, stopped: io.abandoned }))) return false;
    return noGame();
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* cleanup that can't change the result: a failure is said, and the next run's orphan sweep
 * removes what it left */
function cleanUp(layout, args, env, say) {
    try {
        removeWorkdir(layout, args, env);
        fs.rmSync(layout.home(args.runId), { recursive: true, force: true });
        fs.rmSync(layout.tmp(args.runId), { recursive: true, force: true });
    } catch (e) {
        /* Reported: said in the run's log; the run's result stands */
        say(`remote check: cleaning up failed (${e.message}); the next run removes what is left`);
    }
}

/** The whole run: its turn, its folder, the check (twice after a pause); `{ status, tree, attempts }`. */
async function runCheck(layout, args, io) {
    const slots = slotsFor(layout, args);
    process.on('exit', () => slots.markers.remove(process.pid));
    const runners = () => new Set([process.pid, ...slots.live().map(m => m.pid)]);
    const gameNow = () => findGame(listProcesses(), runners()) ?? findHeadlessGame(layout.headless);
    if (!(await waitForTurn(slots, gameNow, io))) return { status: 1, attempts: [] };
    const liveRun = runId => slots.live().some(m => path.basename(m.cwd) === runId);
    removeOrphans(layout, liveRun, Date.now());

    const env = checkEnv(layout, args);
    const watchFor = signalGroup =>
        gameWatch({ findGame: gameNow, signalGroup, now: () => performance.now(), log: io.say });
    const opts = {
        cwd: layout.run(args.runId),
        env,
        out: io.out,
        watchFor,
        abandoned: io.abandoned,
        budgetMs: CHECK_BUDGET_MS,
    };
    const step = (command, { network = false } = {}) =>
        runGroup(sandboxed(layout, args, command, { network }), opts);
    try {
        makeHome(env);
        const prepared = await prepareWorkdir(layout, args, { env, say: io.say, step });
        if (prepared.kind !== 'ready') {
            io.say(`remote check: ${prepared.why}`);
            return { status: 1, attempts: [] };
        }
        const reset = () => resetWorkdir(layout, args, env);
        const attempts = await checkOnceMoreAfterPause(step, { ...io, reset });
        const last = attempts[attempts.length - 1];
        return { status: last.status, tree: prepared.tree, attempts };
    } finally {
        cleanUp(layout, args, env, io.say);
    }
}

/**
 * Notices the laptop going away: a hang-up or termination signal, or a write to the closed ssh
 * channel (EPIPE, ECONNRESET). Another write error is said in the log and ends the run too: the
 * laptop can't be told anything more. Returns `abandoned()`.
 */
export function watchForAbandon(proc, stdout, log) {
    let gone = false;
    stdout.on('error', e => {
        if (e?.code !== 'EPIPE' && e?.code !== 'ECONNRESET')
            log(`remote check: writing to the laptop failed (${e?.code ?? e}): stopping\n`);
        gone = true;
    });
    for (const sig of ['SIGHUP', 'SIGTERM', 'SIGINT']) proc.on(sig, () => (gone = true));
    return () => gone;
}

/** The runner's exit status for a check's: ssh's own 255 means a lost connection, so never 255. */
export const exitStatusFor = status => (status === LOST_CONNECTION_STATUS ? 254 : status);

async function main(argv) {
    const args = parseRunnerArgs(argv);
    if (typeof args === 'string') {
        console.error(args);
        process.exit(2);
    }
    const layout = runnerLayout(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
    if (args.kind === 'ping') {
        const wrong = probeSandbox(layout);
        if (wrong !== undefined) {
            console.error(`gs-check: the sandbox isn't as it should be: ${wrong}`);
            process.exit(1);
        }
        console.log('ready');
        return;
    }
    if (args.kind === 'prepare') {
        prepareMirror(layout, args.repo);
        console.log('ready');
        return;
    }
    if (args.kind === 'result') {
        const result = readResult(layout, args.runId);
        if (result === undefined) {
            console.error(`no result for run ${args.runId}`);
            process.exit(1);
        }
        process.stdout.write(result);
        return;
    }
    for (const dir of [layout.results, layout.logs, layout.runs, layout.homes, layout.tmps])
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    pruneOld([layout.results, layout.logs], Date.now());
    const log = fs.openSync(layout.log(args.runId), 'a', 0o600);
    const abandoned = watchForAbandon(process, process.stdout, line => fs.writeSync(log, line));
    const out = chunk => {
        fs.writeSync(log, chunk);
        if (!abandoned()) process.stdout.write(chunk);
    };
    const io = { out, say: line => out(`${line}\n`), abandoned };
    const started = performance.now();
    const { status, tree, attempts } = await runCheck(layout, args, io);
    const record = attempts.map(({ status, signal, ended, pausedMs }) => ({
        status,
        signal,
        ended,
        pausedMs,
    }));
    fs.writeFileSync(
        layout.result(args.runId),
        JSON.stringify({ run: args.runId, tree, status, attempts: record }),
        { mode: 0o600 },
    );
    io.say(
        `remote check: exited ${status} after ${Math.round((performance.now() - started) / 1000)} s`,
    );
    fs.closeSync(log);
    process.exit(exitStatusFor(status));
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    main(process.argv.slice(2)).catch(e => {
        console.error(`remote check: ${e.message ?? e}`);
        process.exit(1);
    });
