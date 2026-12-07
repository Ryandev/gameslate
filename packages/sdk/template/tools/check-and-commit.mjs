#!/usr/bin/env node
/*
 * `yarn run check`, then `git commit` of only the named paths, in one process, so a commit can
 * only follow a check that exited 0. Why: shell chains let a commit follow something other than
 * the check (a `;` after `echo "exit $?"` on 2026-12-01; a commit chained after `cat`, and in
 * gameslate-n64 after a `;`, on 2026-12-06 while the check had died with 129). Naming the paths
 * keeps other agents' staged work out of the commit. `run check`, not `check`: under Yarn 1
 * `yarn check` is a lockfile check that runs no tests.
 *
 * The same file is the core's `tools/check-and-commit.mjs` and the plugin template's; the
 * template test fails when they differ.
 *
 *   yarn check-and-commit -m "type(scope): description" <path>...
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Parses `-m <message> <path>...`; the problem as a string. */
export function parseArgs(argv) {
    const paths = [];
    let message;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '-m') {
            message = argv[++i];
            if (!message) return 'usage: check-and-commit -m "<message>" <path>...';
        } else paths.push(arg);
    }
    if (!message) return 'a commit message is required: -m "<message>"';
    if (!paths.length) return 'name the paths to commit: never the whole tree in a shared repo';
    return { message, paths };
}

/** Runs the check, then commits `paths`; `run` returns a command's exit status. */
export function checkAndCommit({ message, paths }, run) {
    const check = run('yarn', ['run', 'check']);
    if (check !== 0)
        return { committed: false, reason: `yarn run check exited ${check}: nothing committed` };
    const add = run('git', ['add', '--', ...paths]);
    if (add !== 0) return { committed: false, reason: `git add exited ${add}: nothing committed` };
    /* paths after `--` commit only those paths, whatever else is staged */
    const commit = run('git', ['commit', '-m', message, '--', ...paths]);
    if (commit !== 0) return { committed: false, reason: `git commit exited ${commit}` };
    return { committed: true };
}

/** A child's exit status; one ended by a signal (status null) or never started is a failure. */
export function exitStatus({ status, error }) {
    if (error || status === null) return 1;
    return status;
}

const runInherited = (cmd, args) => exitStatus(spawnSync(cmd, args, { stdio: 'inherit' }));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const parsed = parseArgs(process.argv.slice(2));
    if (typeof parsed === 'string') {
        console.error(parsed);
        process.exit(2);
    }
    const result = checkAndCommit(parsed, runInherited);
    if (!result.committed) {
        console.error(result.reason);
        process.exit(1);
    }
}
