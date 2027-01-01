#!/usr/bin/env node
/*
 * Sets up (or updates) the gaming PC as a check runner for `check-and-commit --remote`
 * (docs/remote-check.md): copies the runner's files to `~/mabel-runner/incoming` on the PC,
 * then runs `deploy/gs-runner-install.sh` there, which puts Node, yarn and the files in place,
 * all inside `~/mabel-runner`. Run it again after changing a runner file, or Playwright.
 *
 * The remote demo's Chromium is installed by this laptop's Playwright (node_modules/playwright-core,
 * copied across), never by a tree's: a check's code runs in the sandbox, offline, and finds the
 * browsers folder read-only.
 *
 *   yarn runner:setup
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireLocalEnv } from './local-env.mjs';
import { RUNNER_DIR_ENV, SHARED_RUNNER_DIR, runnerDir } from './remote-check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/* the runner, the modules it imports, and its wrapper */
export const RUNNER_FILES = [
    'tools/remote-check-runner.mjs',
    'tools/remote-check-cancel.mjs',
    'tools/remote-check-demo.mjs',
    'tools/remote-check-games.mjs',
    'tools/remote-check-group.mjs',
    'tools/remote-check-lease.mjs',
    'tools/remote-check-plugins.mjs',
    'tools/remote-check-resume.mjs',
    'tools/remote-check-sandbox.mjs',
    'tools/remote-check-silence.mjs',
    'tools/remote-check-slots.mjs',
    'tools/remote-check-workdir.mjs',
    'tools/wait-for-quiet.mjs',
    'deploy/gs-check',
    'deploy/gs-runner-shasum',
    'deploy/gs-runner-busctl',
];
/* no agent, X11 or port forwarding to the PC; `-o` forms, which scp takes too */
const SSH_OPTS = [
    ...['-o', 'ForwardAgent=no', '-o', 'ForwardX11=no', '-o', 'ClearAllForwardings=yes'],
    ...['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10'],
];

function run(cmd, args, input) {
    const r = spawnSync(cmd, args, {
        stdio: [input === undefined ? 'ignore' : 'pipe', 'inherit', 'inherit'],
        input,
    });
    if (r.status !== 0) {
        console.error(`runner-setup: ${cmd} ${args[0]} … exited ${r.status ?? r.error}`);
        process.exit(1);
    }
}

/* what the setup sends besides RUNNER_FILES */
const SENT_TOO = ['deploy/gs-runner-install.sh', 'tools/runner-setup.mjs'];

/**
 * The runner files that differ from origin/main here (changed, staged or new), or why that can't
 * be told. Every agent's checks share the PC's runner, so the setup sends only landed files.
 * Why: on 2026-12-23 an unlanded runner bound each run's .git read-only, and six repos' installs
 * failed on it until it was rolled back.
 */
export function unlandedRunnerFiles(git) {
    const files = [...RUNNER_FILES, ...SENT_TOO];
    const changed = git(['diff', '--name-only', 'origin/main', '--', ...files]);
    const added = git(['ls-files', '--others', '--exclude-standard', '--', ...files]);
    if (changed.status !== 0 || added.status !== 0)
        return { kind: 'unknown', why: 'git could not compare the runner with origin/main' };
    const list = `${changed.stdout}\n${added.stdout}`.split('\n').filter(Boolean);
    return list.length === 0 ? { kind: 'landed' } : { kind: 'unlanded', files: [...new Set(list)] };
}

/* what a developer's own runner must still take from main: the sandbox that keeps a checked tree
 * out of the player's files (REMOTE-06) is never tried unreviewed (the security review of #290) */
export const ALWAYS_LANDED = ['tools/remote-check-sandbox.mjs'];

/** What the setup into `dir` may send: everything landed for the shared runner, the sandbox for a developer's. */
export function landedFor(dir, unlanded) {
    if (dir === SHARED_RUNNER_DIR || unlanded.kind !== 'unlanded') return unlanded;
    const files = unlanded.files.filter(f => ALWAYS_LANDED.includes(f));
    return files.length === 0 ? { kind: 'landed' } : { kind: 'unlanded', files };
}

function main() {
    const dir = runnerDir(process.env);
    /* a developer's own runner folder may hold what isn't landed; the shared one only what is */
    const unlanded = unlandedRunnerFiles(args =>
        spawnSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }),
    );
    switch (landedFor(dir, unlanded).kind) {
        case 'landed':
            break;
        case 'unlanded':
            console.error(
                `runner-setup: these differ from origin/main, and every agent's checks use the PC's runner: ${unlanded.files.join(', ')}. Land them first (git fetch, if they have), or try them in a runner of your own: ${RUNNER_DIR_ENV}=mabel-runner-<name>.`,
            );
            process.exit(1);
            break;
        case 'unknown':
            console.error(`runner-setup: ${unlanded.why}`);
            process.exit(1);
            break;
        default:
            throw new Error(`unknown kind ${JSON.stringify(unlanded)}`);
    }
    const pc = requireLocalEnv('MABEL_PC', 'the gaming PC, as an ssh target');
    run('ssh', [...SSH_OPTS, pc, `mkdir -p ${dir}/incoming`]);
    run('scp', [
        '-q',
        ...SSH_OPTS,
        ...RUNNER_FILES.map(f => path.join(ROOT, f)),
        `${pc}:${dir}/incoming/`,
    ]);
    const playwright = spawnSync(
        'tar',
        ['-C', path.join(ROOT, 'node_modules'), '-cf', '-', 'playwright-core'],
        {
            stdio: ['ignore', 'pipe', 'inherit'],
            maxBuffer: 256 * 1024 * 1024,
        },
    );
    if (playwright.status !== 0) {
        console.error(
            `runner-setup: packing node_modules/playwright-core exited ${playwright.status}`,
        );
        process.exit(1);
    }
    run('ssh', [...SSH_OPTS, pc, `tar -xf - -C ${dir}/incoming`], playwright.stdout);
    const install = fs.readFileSync(path.join(ROOT, 'deploy', 'gs-runner-install.sh'));
    run('ssh', [...SSH_OPTS, pc, `${RUNNER_DIR_ENV}=${dir} bash -s`], install);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
