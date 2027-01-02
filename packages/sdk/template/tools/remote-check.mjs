/*
 * `check-and-commit --remote`: the check runs on the gaming PC (its runner, set up by the core's
 * `yarn runner:setup`; `docs/remote-check.md` (in the core repo)), so agents' checks stop queueing on the
 * laptop's one slot. Decided by the maintainer, 2026-12-23.
 *
 * What leaves the laptop, and only to the maintainer's own PC over ssh (`security-design.md` (in the core repo)): a
 * commit object of exactly the tree check-and-commit would commit (HEAD plus the named paths,
 * the same tree it hands the hook), with HEAD's history the PC's mirror lacks, and the named
 * paths as text. Never the working tree: an untracked or unnamed file stays here. The check's
 * log streams back; the PC's result names the tree it checked, and only a 0 for that very tree
 * passes. With the PC unreachable (ssh's 255 before anything was sent) it checks here instead,
 * and says so; any failure after that commits nothing.
 *
 * The same file is the core's `tools/remote-check.mjs` and the plugin template's; the template
 * test fails when they differ.
 */
import { spawn as spawnAsync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCAL_ENV_FILE, findLocalEnv } from './local-env.mjs';

export const REMOTE_ENV = 'MABEL_CHECK_REMOTE';
export const PC_ENV = 'MABEL_PC';
export const RUNNER_DIR_ENV = 'MABEL_RUNNER_DIR';
export const SHARED_RUNNER_DIR = 'mabel-runner';

/**
 * The runner's folder in the PC's home: the one every agent's checks share, or, with
 * MABEL_RUNNER_DIR=mabel-runner-<name>, a developer's own, to try a runner change before
 * it lands (`yarn runner:setup` puts only landed code in the shared one).
 */
export function runnerDir(env) {
    /* empty is unset, as in the install script's ${MABEL_RUNNER_DIR:-…} */
    const dir = env[RUNNER_DIR_ENV] || SHARED_RUNNER_DIR;
    if (!/^mabel-runner(-[a-z0-9]+)?$/.test(dir))
        throw new Error(`${RUNNER_DIR_ENV}=${dir} isn't mabel-runner or mabel-runner-<name>`);
    return dir;
}
/* asked when used: a bad MABEL_RUNNER_DIR fails only what uses the runner */
export const runnerCommand = () => `${runnerDir(process.env)}/bin/gs-check`;
export const mirrorPath = repo => `${runnerDir(process.env)}/repos/${repo}.git`;
export const runRef = runId => `refs/mabel-runs/${runId}`;
/* ssh's own status when it can't connect or the connection drops */
export const SSH_FAILED = 255;
export const SSH_OPTIONS = [
    /* no agent, X11 or port forwarding: code a check runs on the PC must not reach the laptop's keys */
    '-a',
    '-x',
    '-o',
    'ClearAllForwardings=yes',
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=10',
    /* a dropped Wi-Fi link ends the run in a minute, not at TCP's timeout */
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=4',
];
/* what may go on the runner's command line, which ssh hands to the PC's shell */
const SHELL_SAFE = /^[A-Za-z0-9+/=._-]+$/;

/** The mirror's name on the PC: origin's repo name, else the checkout's folder name. */
export function repoName(originUrl, topLevel) {
    const raw = originUrl
        ? originUrl.replace(/\/+$/, '').split(/[/:]/).pop()
        : path.basename(topLevel);
    const name = raw
        .replace(/\.git$/, '')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+/, '');
    if (!name) throw new Error(`can't name the PC's mirror from ${JSON.stringify(raw)}`);
    return name;
}

const fail = reason => ({ passed: false, reason });

/* a first ssh that fails may be one dropped packet: the check asks up to twice more, 5 s apart, before it
 * goes to this laptop's own queue (REMOTE-47) */
export const PREPARE_TRIES = 3;
export const PREPARE_PAUSE_MS = 5000;

/* `prepare` on the PC, asked again while ssh itself fails; the last answer, and the log says each try */
function prepareRunner(deps) {
    let ready = deps.ssh(['prepare', deps.repo], { stream: false });
    for (let tried = 1; ready.status === SSH_FAILED && tried < PREPARE_TRIES; tried++) {
        deps.log(
            `check-and-commit: ssh to the gaming PC failed (255, above): trying again in ${PREPARE_PAUSE_MS / 1000} s (try ${tried + 1} of ${PREPARE_TRIES})`,
        );
        deps.pause(PREPARE_PAUSE_MS);
        ready = deps.ssh(['prepare', deps.repo], { stream: false });
    }
    return ready;
}

/**
 * A check (check-and-commit's shape) that runs on the PC. `deps`:
 * - `ssh(args, { stream })`: runs the runner with `args` on the PC; `{ status, stdout }`,
 *   the output streamed to ours when `stream`;
 * - `git(args, env?)`: a git command here; `{ status, stdout }`;
 * - `pushUrl`: the PC's mirror of this repo, as `git push` takes it; `repo`: its name there;
 * - `secretScan(range)`: `tools/secret-check.sh range <range>` here; `{ status, why }`;
 * - `guard(runId)`: starts what tells the PC to stop that run should this process be stopped, and
 *   returns `{ done() }`, called once the run has ended (REMOTE-17);
 * - `pause(ms)`: waits here, blocking, between two asks for a record, or for the runner;
 * - `runId`: 16 hex digits; `log(line)`; `fallback`: the local check, for an unreachable PC.
 */
export function remoteCheck(deps) {
    return ({ paths, tree, head }) => {
        if (tree === undefined || head === undefined) {
            deps.log('check-and-commit: no tree or no HEAD to send the PC: checking here instead');
            return deps.fallback({ paths });
        }
        const commitPaths = Buffer.from(paths.join('\n')).toString('base64');
        const args = [deps.repo, deps.runId, head, tree, commitPaths];
        const unsafe = args.find(a => !SHELL_SAFE.test(a));
        if (unsafe !== undefined)
            return fail(`won't send ${JSON.stringify(unsafe)} to the PC's shell`);
        const ready = prepareRunner(deps);
        if (ready.status === SSH_FAILED) {
            deps.log(
                `check-and-commit: ssh to the gaming PC failed (255, above) on all ${PREPARE_TRIES} tries: checking here instead`,
            );
            return deps.fallback({ paths });
        }
        if (ready.status !== 0 || ready.stdout.trim() !== 'ready')
            return fail(
                `the PC's runner didn't answer "ready" (${ready.why}): set it up with ` +
                    '`yarn runner:setup` in the core, or commit without --remote. Nothing committed',
            );
        const made = deps.git(['commit-tree', tree, '-p', head, '-m', 'check-and-commit --remote']);
        if (made.status !== 0)
            return fail(`git commit-tree failed (${made.why}): nothing committed`);
        const commit = made.stdout.trim();
        /* the hook's token check, before anything leaves: a refused commit's blobs would stay on the PC */
        const scan = deps.secretScan(`${head}..${commit}`);
        if (scan.status !== 0)
            return fail(
                `the secret check refused the change, or couldn't check it (${scan.why}): nothing sent, nothing committed`,
            );
        /* --no-verify: a pre-push hook guards publishing to origin; this push goes only to the PC */
        const push = deps.git([
            'push',
            '--no-verify',
            '--quiet',
            deps.pushUrl,
            `${commit}:${runRef(deps.runId)}`,
        ]);
        if (push.status !== 0)
            return fail(`git push to the PC failed (${push.why}): nothing committed`);
        deps.log(`check-and-commit: checking on the gaming PC (run ${deps.runId})`);
        /* started before the run: a stop from here on must reach the PC (REMOTE-17) */
        const guard = deps.guard(deps.runId);
        let ran;
        try {
            ran = deps.ssh(['run', deps.repo, deps.runId, head, commit, tree, commitPaths], {
                stream: true,
            });
        } finally {
            guard.done();
        }
        const stopped = ran.status === 0 ? undefined : stoppedReason(deps);
        if (stopped !== undefined) return fail(`${stopped}: nothing committed`);
        if (ran.status === SSH_FAILED)
            return fail(
                'the connection to the PC failed during the check (ssh exited 255): nothing committed',
            );
        if (ran.status !== 0)
            return fail(`the check on the gaming PC failed (${ran.why}): nothing committed`);
        return confirmed(deps, tree);
    };
}

/* whether the PC's record says it stopped the run for want of this laptop's beats (REMOTE-27) */
export const LEASE_ENDED_REASON =
    'the PC heard nothing from this laptop for 90 s (asleep or offline?) and stopped the run: run it again';

/* the limit and the files are in the runner's own lines above; this file has no copy of the number */
export const SILENCE_ENDED_REASON =
    "stopped: no output from the check on the PC (not a test failure; the runner's lines above name the test files it never reported): run it again";

/* how the PC's record says it stopped the run, if it did: 'lease' or 'silence' (REMOTE-27, 29) */
function endedAs(deps) {
    const result = deps.ssh(['result', deps.runId], { stream: false });
    if (result.status !== 0) return undefined;
    try {
        return JSON.parse(result.stdout)?.ended;
    } catch {
        /* Recovered: no readable record says nothing of a stop, so the failure is reported as it was */
        return undefined;
    }
}

export function endedByLease(deps) {
    return endedAs(deps) === 'lease';
}

/** The reason the PC stopped the run, or undefined when its record says it didn't. */
export function stoppedReason(deps) {
    const ended = endedAs(deps);
    if (ended === 'lease') return LEASE_ENDED_REASON;
    return ended === 'silence' ? SILENCE_ENDED_REASON : undefined;
}

/** How often the PC is asked for a finished run's record when the connection itself fails (REMOTE-46). */
const RECORD_ASKS = 4;
const RECORD_PAUSE_MS = 15_000;

/* the record of a run that ended: only a dropped connection is asked again, never an answer */
function askedRecord(deps) {
    const ask = () => deps.ssh(['result', deps.runId], { stream: false });
    let result = ask();
    for (let asked = 1; asked < RECORD_ASKS && result.status === SSH_FAILED; asked += 1) {
        deps.log(
            "check-and-commit: the connection dropped before the PC's record came: asking again",
        );
        deps.pause(RECORD_PAUSE_MS);
        result = ask();
    }
    return result;
}

/* the runner's own record must say this tree passed: an exit 0 alone could be ssh's, not the check's */
function confirmed(deps, tree) {
    const result = askedRecord(deps);
    let record;
    try {
        record = JSON.parse(result.stdout);
    } catch {
        /* Reported: not JSON (a runner that died mid-write) is no record, refused below */
        record = undefined;
    }
    if (result.status !== 0 || record?.status !== 0 || record?.tree !== tree)
        return fail(
            `the PC's record of run ${deps.runId} doesn't say tree ${tree.slice(0, 8)} passed ` +
                `(${result.stdout.trim() || result.why}): nothing committed`,
        );
    if (Array.isArray(record.attempts) && record.attempts.length > 1)
        deps.log('check-and-commit: the check passed on its second run, after a pause for a game');
    return { passed: true };
}

/*
 * `{ status, stdout, why }` of a child. One that never started or was killed has status -1 (no
 * exit status of its own), and `why` says which.
 */
export function ran(r) {
    const stdout = String(r.stdout ?? '');
    if (r.error) return { status: -1, stdout, why: `couldn't start: ${r.error.message}` };
    if (r.status === null) return { status: -1, stdout, why: `killed by ${r.signal}` };
    return { status: r.status, stdout, why: `exit ${r.status}` };
}

const SECRET_CHECK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'secret-check.sh');

/** The repo's main checkout's `.env.local`: a worktree has none of its own (it's git-ignored). */
function mainCheckoutEnvFile(git) {
    const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir']);
    return common.status === 0
        ? path.join(path.dirname(common.stdout.trim()), '.env.local')
        : undefined;
}

/** `git(args, env?)` here, as `ran` reports it; `env` is added to this process's. */
export function localGit(spawn = spawnSync) {
    return (args, env = {}) =>
        ran(
            spawn('git', args, {
                stdio: ['ignore', 'pipe', 'inherit'],
                encoding: 'utf8',
                env: { ...process.env, ...env },
            }),
        );
}

const WATCH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'remote-check-watch.mjs');

/**
 * The watchdog that cancels `runId` on the PC when this process goes away without `done()`
 * (REMOTE-17): its own process group, so Ctrl-C reaches only this process, with a pipe from here
 * that closes however this process ends.
 */
export function watchdogFor(pc, runId, log, spawn = spawnAsync) {
    const child = spawn(process.execPath, [WATCH, pc, runnerCommand(), runId], {
        detached: true,
        stdio: ['pipe', 'ignore', 'ignore'],
    });
    child.on('error', e =>
        log(
            `check-and-commit: the watchdog didn't start (${e.message}): a stop here reaches the PC only when its run next writes`,
        ),
    );
    /* a pipe nobody reads from must not keep this process alive after the check */
    child.stdin.on('error', () => {
        /* Recovered: the watchdog has gone, so there is nobody left to tell */
    });
    child.stdin.unref();
    child.unref();
    return {
        done: () => {
            child.stdin.end('done\n');
        },
    };
}

/**
 * The PC (MABEL_PC: the environment, this checkout's `.env.local`, else the main
 * checkout's) and this repo's mirror name there. Throws when no PC is named.
 */
export function findPcAndRepo(git, envFile = LOCAL_ENV_FILE) {
    const mainEnv = mainCheckoutEnvFile(git);
    const pc =
        findLocalEnv(PC_ENV, process.env, envFile) ??
        (mainEnv && findLocalEnv(PC_ENV, {}, mainEnv));
    if (!pc)
        throw new Error(
            `--remote needs ${PC_ENV}, the gaming PC as an ssh target (user@192.168.1.250): set it in the ` +
                'environment or in .env.local. Nothing checked, nothing committed',
        );
    const origin = git(['remote', 'get-url', 'origin']);
    const top = git(['rev-parse', '--show-toplevel']);
    const repo = repoName(origin.status === 0 ? origin.stdout.trim() : '', top.stdout.trim());
    return { pc, repo };
}

/**
 * `remoteCheck` on this machine: the PC from `findPcAndRepo`, real ssh and git. Throws when no
 * PC is named.
 */
export function remoteCheckFromEnv(
    fallback,
    { spawn = spawnSync, spawnWatch = spawnAsync, envFile = LOCAL_ENV_FILE } = {},
) {
    const git = localGit(spawn);
    const { pc, repo } = findPcAndRepo(git, envFile);
    const ssh = (args, { stream }) =>
        ran(
            spawn('ssh', [...SSH_OPTIONS, pc, runnerCommand(), ...args], {
                stdio: ['ignore', stream ? 'inherit' : 'pipe', 'inherit'],
                encoding: 'utf8',
            }),
        );
    const gitWithSsh = args => git(args, { GIT_SSH_COMMAND: ['ssh', ...SSH_OPTIONS].join(' ') });
    const secretScan = range =>
        ran(
            spawn('sh', [SECRET_CHECK, 'range', range], {
                stdio: ['ignore', 'inherit', 'inherit'],
            }),
        );
    const log = line => console.error(line);
    return remoteCheck({
        guard: runId => watchdogFor(pc, runId, log, spawnWatch),
        ssh,
        git: gitWithSsh,
        secretScan,
        pushUrl: `${pc}:${mirrorPath(repo)}`,
        repo,
        runId: randomBytes(8).toString('hex'),
        log,
        pause: ms => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
        fallback,
    });
}
