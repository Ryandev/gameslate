#!/usr/bin/env node
/*
 * `yarn check`, then `git commit` of only the named paths, in one process, so a commit can only
 * follow a check that exited 0. Why: shell chains twice let a commit follow something other than
 * the check (a `;` after `echo "exit $?"` on 2026-12-01; a commit chained after `cat` on
 * 2026-12-06 while the check had died with 129). Naming the paths keeps other agents' staged
 * work out of the commit (`unattended-work.md`).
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
    const check = run('yarn', ['check']);
    if (check !== 0)
        return { committed: false, reason: `yarn check exited ${check}: nothing committed` };
    const add = run('git', ['add', '--', ...paths]);
    if (add !== 0) return { committed: false, reason: `git add exited ${add}: nothing committed` };
    /* paths after `--` commit only those paths, whatever else is staged */
    const commit = run('git', ['commit', '-m', message, '--', ...paths]);
    if (commit !== 0) return { committed: false, reason: `git commit exited ${commit}` };
    return { committed: true };
}

/* a signal ends a child with status null: that is a failure, never a pass */
const runInherited = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit' }).status ?? 1;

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
