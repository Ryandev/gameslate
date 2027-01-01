/*
 * `yarn ui:demo --remote` (or MABEL_CHECK_REMOTE=1): the whole demo on the gaming PC's runner
 * (docs/remote-check.md, REMOTE-08 to 12), so it stops queueing on the laptop's one slot.
 *
 * What leaves the laptop, and only to the maintainer's own PC over ssh (security-design.md): a
 * commit of the tree the demo here would build from (the working tree's tracked and new files git
 * doesn't ignore, as the policy scans see it; never an ignored file, so no .env.local), with
 * HEAD's history the PC's mirror lacks; a token that opens this laptop's WebKit server; and the
 * files of the unreleased plugin builds MABEL_LOCAL_PLUGINS names (dist/<id>, REMOTE-32). What
 * comes back: the log, the PC's record of the run, and its screenshots (plain PNG names only).
 *
 * WebKit runs here, Chromium there: the PC's WebKit won't start (no EGL driver for its software
 * rendering, 2026-12-23). This laptop serves its WebKit from a namespace with no network and none
 * of this user's files (webkit-server.mjs, behind a gate that admits one WebKit client at a random
 * path); ssh forwards a socket in the PC's run to it, for this run alone, and asks for no other
 * forward (it refuses to start when the ssh config names one).
 *
 * The demo stamp (demo-stamp.mjs) is written here only when the PC's record says the run passed,
 * on the tree sent, and the demo there stamped the lock this tree holds: a full demo, every game,
 * on plugins built from exactly those pins. A demo over unreleased builds never writes it.
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { packLocalPlugins } from './local-plugins.mjs';
import { SHOT_NAME, lockedVersion } from './remote-check-demo.mjs';
import { linkTo, sayRestarts, throughDrops } from './remote-demo-resume.mjs';
import { serveWebkit } from './remote-demo-webkit.mjs';
import {
    runnerCommand,
    LEASE_ENDED_REASON,
    SSH_FAILED,
    SSH_OPTIONS,
    endedByLease,
    findPcAndRepo,
    localGit,
    mirrorPath,
    ran,
    runRef,
    watchdogFor,
} from './remote-check.mjs';

export const LOCK = 'plugins.lock.json';
/* what may go on the runner's command line, which ssh hands to the PC's shell */
const SHELL_SAFE = /^[A-Za-z0-9+/=._-]+$/;
const SOCKET_PATH = /^\/[A-Za-z0-9._/-]+\.sock$/;
/* a demo commits nothing, so it names no paths: one newline, base64, as ssh drops an empty word */
const NO_PATHS = Buffer.from('\n').toString('base64');

const fail = reason => ({ passed: false, reason });
const sha256 = text => createHash('sha256').update(text).digest('hex');

/**
 * The ssh options of the demo's run: the check's, but ClearAllForwardings, which would clear the
 * one forward it asks for too (agent and X11 forwarding stay off; configForwards checks the ssh
 * config adds none): the PC's `remoteSocket` to this laptop's `localSocket`.
 */
export function forwardOptions(remoteSocket, localSocket) {
    const opts = [];
    for (let i = 0; i < SSH_OPTIONS.length; i++) {
        if (SSH_OPTIONS[i] === '-o' && SSH_OPTIONS[i + 1] === 'ClearAllForwardings=yes') {
            i++;
            continue;
        }
        opts.push(SSH_OPTIONS[i]);
    }
    return [...opts, '-o', 'ExitOnForwardFailure=yes', '-R', `${remoteSocket}:${localSocket}`];
}

/** The forwards the ssh config would open for the PC (`ssh -G <pc>`'s lines), which the demo's
 * ssh, not clearing them, would open too. */
export function configForwards(sshG) {
    return sshG.split('\n').filter(line => /^(local|remote|dynamic)forward\s/i.test(line.trim()));
}

/**
 * The tree the demo here would build from: the index, then every tracked and new file git doesn't
 * ignore, as they are now, in a temporary index; `{ tree, head }` or `{ why }`.
 */
export function workingTree(git, tmpDir) {
    const index = path.join(tmpDir, 'index');
    const real = git(['rev-parse', '--path-format=absolute', '--git-path', 'index']);
    const head = git(['rev-parse', '--verify', 'HEAD']);
    if (real.status !== 0 || head.status !== 0) return { why: 'this checkout has no HEAD' };
    if (fs.existsSync(real.stdout.trim())) fs.copyFileSync(real.stdout.trim(), index);
    const added = git(['add', '--all', '--', '.'], { GIT_INDEX_FILE: index });
    if (added.status !== 0) return { why: `git add --all failed (${added.why})` };
    const tree = git(['write-tree'], { GIT_INDEX_FILE: index });
    if (tree.status !== 0) return { why: `git write-tree failed (${tree.why})` };
    return { tree: tree.stdout.trim(), head: head.stdout.trim() };
}

/**
 * Copies the screenshots in `fromDir` (a tar's unpacking) into `outDir`: plain files with plain
 * PNG names at its top level; anything else is left. Returns `{ copied, skipped }`.
 */
export function keepShots(fromDir, outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    let copied = 0;
    let skipped = 0;
    for (const name of fs.readdirSync(fromDir)) {
        const file = path.join(fromDir, name);
        if (!SHOT_NAME.test(name) || !fs.lstatSync(file).isFile()) {
            skipped++;
            continue;
        }
        fs.copyFileSync(file, path.join(outDir, name));
        copied++;
    }
    return { copied, skipped };
}

/**
 * The demo on the PC. `deps`:
 * - `git(args, env?)`, `secretScan(range)`, `pushUrl`, `repo`, `runId`: as remote-check.mjs's;
 * - `ssh(args, { stream, input?, options? })`: the runner on the PC with `args`, `options` in
 *   place of the check's ssh options, `input` as its stdin; `{ status, stdout }`;
 * - `serveWebkit(token)`: starts this laptop's WebKit server; resolves to `{ socket, close }`,
 *   the unix socket it answers on;
 * - `sshConfig()`: `ssh -G <pc>`'s output; `playwright`: this checkout's playwright-core version;
 * - `token`: the server's path, `/` and 32 hex digits; `nextRun()`: a run id and a token for a run that
 *   goes on from one the connection cut off; `sleep(ms)`, and `now()`, a monotonic clock, for the wait;
 * - `fetchShots(runId, outDir)`: the run's screenshots into `outDir`; how many (throws on a
 *   failed fetch, which is said and doesn't decide the run);
 * - `writeStamp(lockHash)`: the demo stamp, for the lock whose text hashes to `lockHash`;
 * - `localPlugins`: the unreleased plugin builds' folders to run over (none: the pins);
 *   `scanPlugins(plugins)`: the secret check over their files as packed;
 * - `tmpDir`, `outDir`, `log(line)`, `fallback()`: the demo here, for an unreachable PC.
 * Resolves to `{ passed }` or `{ passed: false, reason }`.
 */
export async function remoteDemo(deps) {
    const sent = workingTree(deps.git, deps.tmpDir);
    if (sent.tree === undefined) return fail(`${sent.why}: nothing sent`);
    const args = [deps.repo, deps.runId, sent.head, sent.tree];
    const unsafe = args.find(a => !SHELL_SAFE.test(a));
    if (unsafe !== undefined) return fail(`won't send ${JSON.stringify(unsafe)} to the PC's shell`);
    const forwards = configForwards(deps.sshConfig());
    if (forwards.length > 0)
        return fail(
            `the ssh config opens forwards to the PC (${forwards.join('; ')}), which the demo's ssh would open too: nothing sent`,
        );
    const local = deps.localPlugins.length > 0 ? packLocalPlugins(deps.localPlugins) : undefined;
    const ready = deps.ssh(['prepare', deps.repo], { stream: false });
    if (ready.status === SSH_FAILED) {
        deps.log(
            'ui:demo: ssh to the gaming PC failed (255, above): running the demo here instead',
        );
        return deps.fallback();
    }
    if (ready.status !== 0 || ready.stdout.trim() !== 'ready')
        return fail(
            `the PC's runner didn't answer "ready" (${ready.why}): set it up with yarn runner:setup`,
        );
    const treeLock = deps.git(['cat-file', 'blob', `${sent.tree}:yarn.lock`]);
    const wanted =
        treeLock.status === 0 ? lockedVersion(treeLock.stdout, 'playwright-core') : undefined;
    if (wanted !== deps.playwright)
        return fail(
            `this checkout's Playwright is ${deps.playwright}, the tree's yarn.lock wants ${wanted}: run yarn install (and yarn runner:setup), then again`,
        );
    const made = deps.git(['commit-tree', sent.tree, '-p', sent.head, '-m', 'ui:demo --remote']);
    if (made.status !== 0) return fail(`git commit-tree failed (${made.why})`);
    const commit = made.stdout.trim();
    const secret = secretFound(deps, `${sent.head}..${commit}`, local);
    if (secret !== undefined) return fail(`${secret}: nothing sent`);
    return runAndRead(deps, { ...sent, commit, local });
}

/* why the secret check stops the tree's change or the plugin builds from going, if it does */
function secretFound(deps, range, local) {
    const tree = deps.secretScan(range);
    if (tree.status !== 0)
        return `the secret check refused the tree, or couldn't check it (${tree.why})`;
    if (local === undefined) return undefined;
    const builds = deps.scanPlugins(local.plugins);
    return builds.status === 0
        ? undefined
        : `the secret check refused the plugin builds, or couldn't check them (${builds.why})`;
}

const buildName = ({ id, version }) => `${id} ${version}`;
const namesOf = local => local.builds.map(buildName).join(', ');

/* the demo in one run on the PC, or more when the connection drops (remote-demo-resume.mjs) */
async function runAndRead(deps, sent) {
    const { local } = sent;
    const link = linkTo(deps);
    const goods = {
        ...{ ...sent, link },
        job: local === undefined ? 'demo' : 'demo-local',
        /* two demos over different builds may run at once from one checkout: each its own pictures */
        outDir:
            local === undefined
                ? deps.outDir
                : path.join(deps.outDir, `local-${local.builds.map(b => b.id).join('+')}`),
    };
    let resumed = false;
    return throughDrops({
        first: { runId: deps.runId, token: deps.token },
        nextRun: deps.nextRun,
        attempt: (run, from) => {
            resumed ||= from !== undefined;
            return oneRun(deps, goods, { ...run, from });
        },
        finish: async (run, ended) => {
            await bringShots(deps, goods, run.runId);
            const result = await judgeRun(deps, goods, { runId: run.runId, ended });
            if (resumed) await sayRestarts(link, run.runId, deps.log);
            return result;
        },
        link,
        log: deps.log,
    });
}

/* why a run whose ssh failed was cut off, or undefined when it ended by itself */
function whyLost(deps, runId, ended) {
    if (ended.status === 0) return undefined;
    if (endedByLease({ ...deps, runId })) return LEASE_ENDED_REASON;
    return ended.status === SSH_FAILED
        ? 'the connection to the PC failed during the demo (ssh exited 255)'
        : undefined;
}

/* one run, on one connection: the tree pushed for it, a socket, a WebKit and a token of its own */
async function oneRun(deps, { head, tree, commit, local, job }, { runId, token, from }) {
    const lost = (why, started) => ({ kind: 'lost', why, started });
    const isUp = () => deps.ssh(['prepare', deps.repo], { stream: false }).status !== SSH_FAILED;
    const push = deps.git([
        'push',
        '--no-verify',
        '--quiet',
        deps.pushUrl,
        `${commit}:${runRef(runId)}`,
    ]);
    /* git has one exit status for a refused push and a lost connection: the PC says which */
    if (push.status !== 0)
        return isUp()
            ? { kind: 'failed', reason: `git push to the PC failed (${push.why})` }
            : lost('the connection to the PC failed before the demo', false);
    const where = deps.ssh(['socket', runId], { stream: false });
    if (where.status === SSH_FAILED)
        return lost('the connection to the PC failed before the demo', false);
    const socketPath = where.stdout.trim();
    if (where.status !== 0 || !SOCKET_PATH.test(socketPath))
        return {
            kind: 'failed',
            reason: `the PC named no socket for the run's WebKit (${where.why})`,
        };
    const server = await deps.serveWebkit(token);
    deps.log(`ui:demo: running the demo on the gaming PC (run ${runId}), WebKit from here`);
    if (local !== undefined) deps.log(`ui:demo: over the unreleased builds of ${namesOf(local)}`);
    /* started before the run, like a check's: it beats the PC's lease and cancels the run (REMOTE-24) */
    const guard = deps.guard(runId);
    let ended;
    try {
        const args = ['run', deps.repo, runId, head, commit, tree, NO_PATHS, job];
        ended = deps.ssh(from === undefined ? args : [...args, from], {
            stream: true,
            input: `${token}\n${local === undefined ? '' : local.text}`,
            options: forwardOptions(socketPath, server.socket),
        });
    } finally {
        guard.done();
        server.close();
    }
    const why = whyLost(deps, runId, ended);
    return why === undefined ? { kind: 'ended', ran: ended } : lost(why, true);
}

/* the run's screenshots, fetched again once when the connection was what failed */
async function bringShots(deps, { outDir, link }, runId) {
    const fetch = () => {
        const shots = deps.fetchShots(runId, outDir);
        if (shots > 0) deps.log(`ui:demo: ${shots} screenshot(s) from the PC in ${outDir}`);
    };
    try {
        try {
            fetch();
        } catch (e) {
            const up = deps.ssh(['prepare', deps.repo], { stream: false }).status !== SSH_FAILED;
            /* Recovered: a lost connection is waited for and the fetch tried once more; else thrown */
            if (up || !(await link.wait())) throw e;
            fetch();
        }
    } catch (e) {
        /* Reported: the screenshots are for reading a run, not its result, which the record decides */
        deps.log(
            `ui:demo: the run's screenshots didn't come back: ${e instanceof Error ? e.message : String(e)}`,
        );
    }
}

/* the verdict on a run that ended: an exit 0 counts only by the PC's own record of the run */
async function judgeRun(deps, { tree, job, local, link }, { runId, ended }) {
    if (ended.status !== 0)
        return fail(
            jobRefused(deps, local, runId) ?? `the demo on the gaming PC failed (${ended.why})`,
        );
    const record = await passedRecord(link, { runId, tree, job });
    if (typeof record === 'string') return fail(record);
    if (local === undefined) return stampIfPassed(deps, tree, record);
    const missing = notRunOver(local, record);
    if (missing.length > 0)
        return fail(
            `the demo on the gaming PC passed, but its record doesn't say it ran over ${missing.join(', ')}: it proves nothing of ${missing.length > 1 ? 'them' : 'it'}`,
        );
    deps.log(
        `ui:demo: passed over the unreleased builds of ${namesOf(local)}, not the pins: nothing recorded for a pin commit`,
    );
    return { passed: true };
}

/* the builds sent that the PC's record doesn't say its build installed, by id and version */
function notRunOver(local, record) {
    const ran = Array.isArray(record.builds) ? record.builds : [];
    return local.builds
        .filter(({ id, version }) => !ran.some(b => b?.id === id && b.version === version))
        .map(buildName);
}

/* a runner from before local builds refuses the job by name, often before it has read the builds
 * (so ssh's own failure, EPIPE, says nothing useful), and leaves no record of the run */
function jobRefused(deps, local, runId) {
    if (local === undefined) return undefined;
    const { status } = deps.ssh(['result', runId], { stream: false });
    if (status === 0) return undefined;
    return 'run yarn runner:setup if the PC said above that the job "demo-local" is malformed: its runner is from before local builds. It ran nothing and kept no record of this run';
}

/* the PC's own record that this tree passed as `job`, or why it can't be said to have */
async function passedRecord(link, { runId, tree, job }) {
    const result = await link.ask(['result', runId]);
    let record;
    try {
        record = JSON.parse(result.stdout);
    } catch {
        /* Reported: not JSON (a runner that died mid-write) is no record, refused below */
        record = undefined;
    }
    if (result.status !== 0 || record?.status !== 0 || record?.tree !== tree || record?.job !== job)
        return `the PC's record of run ${runId} doesn't say the demo passed on tree ${tree.slice(0, 8)}`;
    return record;
}

/* the stamp needs the PC's demo's own stamp of this lock */
function stampIfPassed(deps, tree, record) {
    const lock = deps.git(['cat-file', 'blob', `${tree}:${LOCK}`]);
    if (lock.status !== 0)
        return fail(`can't read ${LOCK} of tree ${tree.slice(0, 8)} (${lock.why})`);
    const lockHash = sha256(lock.stdout);
    if (record.demo === lockHash) deps.writeStamp(lockHash);
    else
        deps.log(
            "ui:demo: passed, but the PC's demo didn't stamp this tree's pins: nothing recorded for a pin commit",
        );
    return { passed: true };
}

/**
 * The secret check over the packed builds, the very bytes that go: status 0 is clean. It names
 * the files a token is in, never the token.
 */
export function scanPlugins(patterns) {
    /* -c reads all it is given: grep stopping at its first match would close the pipe on us */
    const grep = input =>
        ran(
            spawnSync('grep', ['-caE', '-f', patterns], {
                input,
                stdio: ['pipe', 'pipe', 'inherit'],
                encoding: 'utf8',
            }),
        );
    return plugins => {
        const files = plugins.flatMap(({ id, files }) =>
            files.map(f => ({ name: `${id}/${f.path}`, bytes: Buffer.from(f.base64, 'base64') })),
        );
        const all = grep(Buffer.concat(files.flatMap(f => [f.bytes, Buffer.from('\n')])));
        /* grep's own statuses: 0 found, 1 nothing found, anything else it couldn't look */
        if (all.status === 1) return { ...all, status: 0 };
        if (all.status !== 0) return { ...all, status: -1 };
        const named = files.filter(f => grep(f.bytes).status === 0).map(f => f.name);
        return { ...all, status: 1, why: `shaped like a token: ${named.join(', ')}` };
    };
}

/* the PC's own budget is 2 h a step; past this the laptop stops waiting, and the runner, seeing
 * its ssh gone, stops the run and frees its slot (watchForAbandon) */
export const DEMO_WAIT_MS = 3 * 3_600_000;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const newRun = () => ({
    runId: randomBytes(8).toString('hex'),
    token: `/${randomBytes(16).toString('hex')}`,
});

/** The demo on the PC from this checkout: the PC from MABEL_PC, real ssh, git and tar. */
export function remoteDemoFromEnv({ root, outDir, fallback, writeStamp, localPlugins }) {
    const git = localGit();
    const { pc, repo } = findPcAndRepo(git);
    const ssh = (args, { stream, input, options = SSH_OPTIONS }) => {
        const r = spawnSync('ssh', [...options, pc, runnerCommand(), ...args], {
            stdio: [
                input === undefined ? 'ignore' : 'pipe',
                stream ? 'inherit' : 'pipe',
                'inherit',
            ],
            input,
            encoding: 'utf8',
            timeout: DEMO_WAIT_MS,
            killSignal: 'SIGKILL',
        });
        if (r.error?.code === 'ETIMEDOUT')
            return {
                status: 1,
                stdout: '',
                why: `no answer from the gaming PC to "${args[0]}" in ${DEMO_WAIT_MS / 3_600_000} h (a game running there pauses a demo): stopped, run it again`,
            };
        return ran(r);
    };
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-remote-demo-'));
    const fetchShots = (runId, into) => {
        const unpack = fs.mkdtempSync(path.join(tmpDir, 'shots-'));
        const tar = spawnSync('ssh', [...SSH_OPTIONS, pc, runnerCommand(), 'shots', runId], {
            stdio: ['ignore', 'pipe', 'inherit'],
            maxBuffer: 512 * 1024 * 1024,
        });
        if (tar.status !== 0)
            throw new Error(
                `fetching run ${runId}'s screenshots exited ${tar.status ?? tar.error}`,
            );
        const x = spawnSync(
            'tar',
            ['-x', '--no-same-owner', '--no-same-permissions', '-C', unpack],
            {
                input: tar.stdout,
                stdio: ['pipe', 'inherit', 'inherit'],
            },
        );
        if (x.status !== 0)
            throw new Error(`unpacking run ${runId}'s screenshots exited ${x.status}`);
        const kept = keepShots(unpack, into);
        /* the PC filtered with the same rule: anything dropped here is something unexpected */
        if (kept.skipped > 0)
            console.error(`ui:demo: ${kept.skipped} file(s) from the PC not kept`);
        return kept.copied;
    };
    return remoteDemo({
        git: (args, env = {}) =>
            git(args, { GIT_SSH_COMMAND: ['ssh', ...SSH_OPTIONS].join(' '), ...env }),
        ssh,
        guard: runId => watchdogFor(pc, runId, line => console.error(line)),
        secretScan: range =>
            ran(
                spawnSync('sh', [path.join(root, 'tools/secret-check.sh'), 'range', range], {
                    stdio: 'inherit',
                }),
            ),
        pushUrl: `${pc}:${mirrorPath(repo)}`,
        repo,
        ...newRun(),
        nextRun: newRun,
        sleep,
        serveWebkit: serveWebkit(root, tmpDir),
        sshConfig: () => String(spawnSync('ssh', ['-G', pc], { encoding: 'utf8' }).stdout ?? ''),
        playwright: JSON.parse(
            fs.readFileSync(path.join(root, 'node_modules/playwright-core/package.json'), 'utf8'),
        ).version,
        localPlugins,
        scanPlugins: scanPlugins(path.join(root, 'tools/secret-patterns.ere')),
        fetchShots,
        writeStamp,
        tmpDir,
        outDir,
        log: line => console.error(line),
        fallback,
    }).finally(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
}
