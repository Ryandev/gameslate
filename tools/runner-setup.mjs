#!/usr/bin/env node
/*
 * Sets up (or updates) the gaming PC as a check runner for `check-and-commit --remote`
 * (docs/remote-check.md): copies the runner's files to `~/gameslate-runner/incoming` on the PC,
 * then runs `deploy/gs-runner-install.sh` there, which puts Node, yarn and the files in place,
 * all inside `~/gameslate-runner`. Run it again after changing a runner file.
 *
 *   yarn runner:setup
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireLocalEnv } from './local-env.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/* the runner, the modules it imports, and its wrapper */
export const RUNNER_FILES = [
    'tools/remote-check-runner.mjs',
    'tools/remote-check-games.mjs',
    'tools/remote-check-group.mjs',
    'tools/remote-check-sandbox.mjs',
    'tools/remote-check-slots.mjs',
    'tools/remote-check-workdir.mjs',
    'tools/wait-for-quiet.mjs',
    'deploy/gs-check',
    'deploy/gs-runner-shasum',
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

function main() {
    const pc = requireLocalEnv('GAMESLATE_PC', 'the gaming PC, as an ssh target');
    run('ssh', [...SSH_OPTS, pc, 'mkdir -p gameslate-runner/incoming']);
    run('scp', [
        '-q',
        ...SSH_OPTS,
        ...RUNNER_FILES.map(f => path.join(ROOT, f)),
        `${pc}:gameslate-runner/incoming/`,
    ]);
    const install = fs.readFileSync(path.join(ROOT, 'deploy', 'gs-runner-install.sh'));
    run('ssh', [...SSH_OPTS, pc, 'bash -s'], install);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
