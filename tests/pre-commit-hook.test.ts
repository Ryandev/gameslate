import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { CHECKED_TREE_ENV, readCommitTree } from '../tools/check-and-commit.mjs';

/*
 * The core's pre-commit hook skips its lint caps for the tree `yarn check-and-commit` just
 * checked, which ran them, so a `--remote` commit runs no full lint on the laptop (REMOTE-02).
 * The hook's tail runs in a scratch repo with a fake `yarn` that says it ran.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TOOLS = [
    'check-and-commit.mjs',
    'identity-check.mjs',
    'remote-check.mjs',
    'local-env.mjs',
    'new-lint-problems.mjs',
];
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && k !== CHECKED_TREE_ENV),
);
const made: string[] = [];
afterEach(() => {
    for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchRepo() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-hook-'));
    made.push(dir);
    const git = (args: string[]) =>
        execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: outsideGit }).trim();
    git(['init', '-q']);
    fs.mkdirSync(path.join(dir, 'tools'));
    for (const file of TOOLS)
        fs.copyFileSync(path.join(ROOT, 'tools', file), path.join(dir, 'tools', file));
    /* the hook from its lint step on: the token and pin checks have tests of their own */
    const lines = fs.readFileSync(path.join(ROOT, '.githooks/pre-commit'), 'utf8').split('\n');
    const from = lines.findIndex(l => l.includes('demo-stamp.mjs check-staged'));
    expect(from).toBeGreaterThan(0);
    const hook = path.join(dir, 'hook.sh');
    fs.writeFileSync(hook, ['#!/bin/sh', ...lines.slice(from + 1), ''].join('\n'));
    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'yarn'), '#!/bin/sh\necho "yarn $*"\n', { mode: 0o755 });
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    git(['add', 'a.txt']);
    const runHook = (env: Record<string, string> = {}) =>
        spawnSync('sh', [hook], {
            cwd: dir,
            encoding: 'utf8',
            env: { ...outsideGit, PATH: `${bin}:${process.env.PATH}`, ...env },
        });
    const tree = readCommitTree(['a.txt'], (cmd, args, options) =>
        spawnSync(cmd, args, { ...options, cwd: dir, env: { ...outsideGit, ...options.env } }),
    );
    return { dir, runHook, tree };
}

describe("the core's pre-commit hook", () => {
    it('REMOTE-02: runs no lint caps for the tree check-and-commit checked', () => {
        const { runHook, tree } = scratchRepo();
        expect(tree).toMatch(/^[0-9a-f]{40}$/);
        const r = runHook({ [CHECKED_TREE_ENV]: tree ?? '' });
        expect(r.status).toBe(0);
        expect(r.stdout).not.toContain('yarn lint:caps');
    }, 20_000);

    it('REMOTE-02: runs the lint caps for a plain commit, or a tree no check saw', () => {
        const { runHook } = scratchRepo();
        expect(runHook().stdout).toContain('yarn lint:caps');
        const other = runHook({ [CHECKED_TREE_ENV]: 'f'.repeat(40) });
        expect(other.stdout).toContain('yarn lint:caps');
    }, 20_000);
});
