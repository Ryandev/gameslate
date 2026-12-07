import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    CHECKED_TREE_ENV,
    checkAndCommit,
    exitStatus,
    inheritedRunner,
    parseArgs,
    readCommitTree,
    treeWasChecked,
} from '../tools/check-and-commit.mjs';

/*
 * The same file is the core's `tests/check-and-commit.test.ts` and the plugin template's
 * `plugin/check-and-commit.test.ts`; the template test fails when they differ.
 */

/* records each command; answers with the status given for the command line it starts with */
function runner(statuses: Record<string, number>) {
    const calls: string[] = [];
    const envs: Record<string, Record<string, string> | undefined> = {};
    const run = (cmd: string, args: readonly string[], env?: Record<string, string>) => {
        const line = [cmd, ...args].join(' ');
        calls.push(line);
        envs[line] = env;
        return Object.entries(statuses).find(([start]) => line.startsWith(start))?.[1] ?? 0;
    };
    return { calls, envs, run };
}

const commit = { message: 'test(x): y', paths: ['a.ts', 'b.ts'] };
const TREE = 'a'.repeat(40);
const noTree = () => undefined;

describe('checkAndCommit', () => {
    it.each([
        ['the check fails', { 'yarn run check': 1 }, 'yarn run check exited 1: nothing committed'],
        [
            'the check is killed (129)',
            { 'yarn run check': 129 },
            'yarn run check exited 129: nothing committed',
        ],
    ])('commits nothing when %s', (_, statuses, reason) => {
        const { calls, run } = runner(statuses);
        expect(checkAndCommit(commit, run, noTree)).toEqual({ committed: false, reason });
        expect(calls).toEqual(['yarn run check']);
    });

    it('commits nothing when git add fails', () => {
        const { calls, run } = runner({ 'git add': 128 });
        expect(checkAndCommit(commit, run, noTree)).toEqual({
            committed: false,
            reason: 'git add exited 128: nothing committed',
        });
        expect(calls).toEqual(['yarn run check', 'git add -- a.ts b.ts']);
    });

    it('after a passing check, commits only the named paths', () => {
        const { calls, run } = runner({});
        expect(checkAndCommit(commit, run, noTree)).toEqual({ committed: true });
        expect(calls).toEqual([
            'yarn run check',
            'git add -- a.ts b.ts',
            'git commit -m test(x): y -- a.ts b.ts',
        ]);
    });

    it('reports a failed commit', () => {
        const { run } = runner({ 'git commit': 1 });
        expect(checkAndCommit(commit, run, noTree)).toEqual({
            committed: false,
            reason: 'git commit exited 1',
        });
    });
});

describe('checkAndCommit hands the checked tree to the hook', () => {
    it('reads the tree before the check, and passes it to git commit only', () => {
        const order: string[] = [];
        const { calls, envs, run } = runner({});
        const readTree = (paths: readonly string[]) => {
            order.push(`readTree ${paths.join(' ')}`);
            return TREE;
        };
        const logged = (cmd: string, args: readonly string[], env?: Record<string, string>) => {
            order.push(cmd);
            return run(cmd, args, env);
        };
        expect(checkAndCommit(commit, logged, readTree)).toEqual({ committed: true });
        expect(order[0]).toBe('readTree a.ts b.ts');
        expect(calls[2]).toBe('git commit -m test(x): y -- a.ts b.ts');
        expect(envs['git commit -m test(x): y -- a.ts b.ts']).toEqual({ [CHECKED_TREE_ENV]: TREE });
        expect(envs['yarn run check']).toBeUndefined();
    });

    it('passes no tree when it could not read one, so the hook runs in full', () => {
        const { envs, run } = runner({});
        checkAndCommit(commit, run, noTree);
        expect(envs['git commit -m test(x): y -- a.ts b.ts']).toEqual({});
    });
});

describe('inheritedRunner', () => {
    /* a SIGHUP reached the check through a background shell's stdin (129, 2026-12-06) */
    it('gives the child no stdin, inherits its output, and adds env', () => {
        const seen: SpawnSyncOptions[] = [];
        const run = inheritedRunner((_cmd, _args, options) => {
            seen.push(options);
            return { status: 3 };
        });
        expect(run('yarn', ['run', 'check'], { EXTRA: '1' })).toBe(3);
        expect(seen[0]?.stdio).toEqual(['ignore', 'inherit', 'inherit']);
        expect(seen[0]?.env).toMatchObject({ EXTRA: '1', PATH: process.env.PATH });
    });
});

describe('treeWasChecked', () => {
    const other = 'b'.repeat(40);
    it.each([
        ['the checked tree is the hook tree', TREE, TREE, true],
        ['a sha-256 tree matches', 'c'.repeat(64), 'c'.repeat(64), true],
        ['no tree was handed over (a plain git commit)', undefined, TREE, false],
        ['the tree changed after the check', TREE, other, false],
        ['git write-tree failed in the hook', TREE, undefined, false],
        ['both are empty', '', '', false],
        ['the handed-over value is not a tree id', 'yes', 'yes', false],
    ])('%s', (_, checked, own, expected) => {
        expect(treeWasChecked(checked, own)).toBe(expected);
    });
});

/* the hook skips only for the tree check-and-commit read, in a real repo with a real hook */
describe('the checked tree in a real commit', () => {
    const TOOL = fileURLToPath(new URL('../tools/check-and-commit.mjs', import.meta.url));
    const GIT_CONFIG = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
    const GIT_CONFIG_SIGN = ['-c', 'commit.gpgsign=false'];
    /* this test may itself run inside a pre-commit hook, whose GIT_* point at the outer repo */
    const outsideGit = (env: NodeJS.ProcessEnv, keep: string[] = []) =>
        Object.fromEntries(
            Object.entries(env).filter(([k]) => !k.startsWith('GIT_') || keep.includes(k)),
        );

    function repo() {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-and-commit-test-'));
        const hooks = path.join(dir, '.hooks');
        fs.mkdirSync(hooks);
        const marker = path.join(dir, '.hook-exit');
        fs.writeFileSync(
            path.join(hooks, 'pre-commit'),
            `#!/bin/sh\n"${process.execPath}" "${TOOL}" --tree-checked; echo $? > "${marker}"\n`,
            { mode: 0o755 },
        );
        const git = (args: string[], env: Record<string, string> = {}) => {
            const result = spawnSync('git', [...GIT_CONFIG, ...GIT_CONFIG_SIGN, ...args], {
                cwd: dir,
                encoding: 'utf8',
                env: { ...outsideGit(process.env), ...env },
            });
            expect(result.status, result.stderr).toBe(0);
            return result.stdout;
        };
        git(['init', '-q']);
        git(['config', 'core.hooksPath', hooks]);
        fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
        fs.writeFileSync(path.join(dir, 'b.txt'), 'one\n');
        git(['add', 'a.txt', 'b.txt']);
        git(['commit', '-q', '-m', 'init']);
        const readTree = (paths: string[]) =>
            readCommitTree(paths, (cmd, args, options) =>
                spawnSync(cmd, args, {
                    ...options,
                    cwd: dir,
                    env: outsideGit(options.env ?? {}, ['GIT_INDEX_FILE']),
                }),
            );
        const hookExit = () => fs.readFileSync(marker, 'utf8').trim();
        return { dir, git, readTree, hookExit };
    }

    it('skips for the tree read before the check, and runs for a plain commit', () => {
        const { dir, git, readTree, hookExit } = repo();
        fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
        fs.writeFileSync(path.join(dir, 'b.txt'), 'not committed\n');
        const tree = readTree(['a.txt']);
        expect(tree).toMatch(/^[0-9a-f]{40}$/);
        /* read in a throwaway index: nothing staged in the real one */
        expect(git(['diff', '--cached', '--name-only'])).toBe('');
        git(['add', '--', 'a.txt']);
        git(['commit', '-q', '-m', 'x', '--', 'a.txt'], { [CHECKED_TREE_ENV]: tree ?? '' });
        expect(hookExit()).toBe('0');

        fs.writeFileSync(path.join(dir, 'a.txt'), 'three\n');
        git(['commit', '-q', '-m', 'plain', '--', 'a.txt']);
        expect(hookExit()).toBe('1');
    }, 20_000);

    it('runs when a committed file changed after the tree was read', () => {
        const { dir, git, readTree, hookExit } = repo();
        fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
        const tree = readTree(['a.txt']);
        fs.writeFileSync(path.join(dir, 'a.txt'), 'edited during the check\n');
        git(['commit', '-q', '-m', 'x', '--', 'a.txt'], { [CHECKED_TREE_ENV]: tree ?? '' });
        expect(hookExit()).toBe('1');
    }, 20_000);
});

describe('parseArgs', () => {
    it.each([
        [['-m', 'msg', 'a.ts'], { message: 'msg', paths: ['a.ts'] }],
        [['a.ts', '-m', 'msg', 'b.ts'], { message: 'msg', paths: ['a.ts', 'b.ts'] }],
        [['a.ts'], 'a commit message is required: -m "<message>"'],
        [['-m'], 'usage: check-and-commit -m "<message>" <path>...'],
        [['-m', 'msg'], 'name the paths to commit: never the whole tree in a shared repo'],
    ])('%j', (argv, expected) => {
        expect(parseArgs(argv)).toEqual(expected);
    });
});

describe('exitStatus', () => {
    it.each([
        ['exits 0', { status: 0 }, 0],
        ['exits 1', { status: 1 }, 1],
        ['is killed by a signal', { status: null }, 1],
        ['never starts', { status: null, error: new Error('spawn yarn ENOENT') }, 1],
        ['times out', { status: 0, error: new Error('spawnSync yarn ETIMEDOUT') }, 1],
    ])('a child that %s', (_, result, expected) => {
        expect(exitStatus(result)).toBe(expected);
    });

    it('a real child killed by a signal is a failure', () => {
        const killed = spawnSync(process.execPath, ['-e', "process.kill(process.pid, 'SIGHUP')"]);
        expect(killed.signal).toBe('SIGHUP');
        expect(exitStatus(killed)).toBe(1);
    });
});
