import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
    CHECKED_TREE_ENV,
    COMMIT_PATHS_ENV,
    checkAndCommit,
    exitStatus,
    hookMaySkip,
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
const allOnDisk = () => true;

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
        expect(checkAndCommit(commit, run, noTree, allOnDisk)).toEqual({
            committed: false,
            reason,
        });
        expect(calls).toEqual(['yarn run check']);
    });

    it('tells the check the paths it will commit, so a lint of tracked files lints new ones too', () => {
        const { envs, run } = runner({});
        checkAndCommit(commit, run, noTree, allOnDisk);
        expect(envs['yarn run check']).toEqual({ [COMMIT_PATHS_ENV]: 'a.ts\nb.ts' });
    });

    it('commits nothing when git add fails', () => {
        const { calls, run } = runner({ 'git add': 128 });
        expect(checkAndCommit(commit, run, noTree, allOnDisk)).toEqual({
            committed: false,
            reason: 'git add exited 128: nothing committed',
        });
        expect(calls).toEqual(['yarn run check', 'git add -- a.ts b.ts']);
    });

    it('after a passing check, commits only the named paths', () => {
        const { calls, run } = runner({});
        expect(checkAndCommit(commit, run, noTree, allOnDisk)).toEqual({ committed: true });
        expect(calls).toEqual([
            'yarn run check',
            'git add -- a.ts b.ts',
            'git commit -m test(x): y -- a.ts b.ts',
        ]);
    });

    it('reports a failed commit', () => {
        const { run } = runner({ 'git commit': 1 });
        expect(checkAndCommit(commit, run, noTree, allOnDisk)).toEqual({
            committed: false,
            reason: 'git commit exited 1',
        });
    });
});

describe('checkAndCommit with files edited during the check', () => {
    it('commits nothing when the tree to commit changed while the check ran', () => {
        const { calls, run } = runner({});
        const trees = ['a'.repeat(40), 'b'.repeat(40)];
        expect(checkAndCommit(commit, run, () => trees.shift(), allOnDisk)).toEqual({
            committed: false,
            reason: 'the named files changed during the check: nothing committed',
        });
        expect(calls).toEqual(['yarn run check']);
    });

    it('commits when the tree is the one checked', () => {
        const { run } = runner({});
        expect(checkAndCommit(commit, run, () => 'a'.repeat(40), allOnDisk)).toEqual({
            committed: true,
        });
    });
});

describe('checkAndCommit with a deleted path', () => {
    it('adds only the paths on disk, and commits the deleted one too', () => {
        const { calls, run } = runner({});
        expect(checkAndCommit(commit, run, noTree, p => p !== 'b.ts')).toEqual({ committed: true });
        expect(calls).toEqual([
            'yarn run check',
            'git add -- a.ts',
            'git commit -m test(x): y -- a.ts b.ts',
        ]);
    });

    it('runs no git add when every path is deleted', () => {
        const { calls, run } = runner({});
        expect(checkAndCommit(commit, run, noTree, () => false)).toEqual({ committed: true });
        expect(calls).toEqual(['yarn run check', 'git commit -m test(x): y -- a.ts b.ts']);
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
        expect(checkAndCommit(commit, logged, readTree, allOnDisk)).toEqual({ committed: true });
        expect(order[0]).toBe('readTree a.ts b.ts');
        expect(calls[2]).toBe('git commit -m test(x): y -- a.ts b.ts');
        expect(envs['git commit -m test(x): y -- a.ts b.ts']).toEqual({ [CHECKED_TREE_ENV]: TREE });
        /* the check gets the paths it lints, never the tree */
        expect(envs['yarn run check']).toEqual({ [COMMIT_PATHS_ENV]: 'a.ts\nb.ts' });
    });

    it('passes no tree when it could not read one, so the hook runs in full', () => {
        const { envs, run } = runner({});
        checkAndCommit(commit, run, noTree, allOnDisk);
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

    /* a tree handed to us (say by an outer hook's environment) was not checked by this run */
    it('passes no inherited checked tree to the check, git add or git commit', () => {
        const seen: Record<string, SpawnSyncOptions> = {};
        const run = inheritedRunner((cmd, args, options) => {
            seen[[cmd, ...args].join(' ')] = options;
            return { status: 0 };
        });
        const before = process.env[CHECKED_TREE_ENV];
        process.env[CHECKED_TREE_ENV] = TREE;
        try {
            expect(checkAndCommit(commit, run, noTree, allOnDisk)).toEqual({ committed: true });
        } finally {
            if (before === undefined) delete process.env[CHECKED_TREE_ENV];
            else process.env[CHECKED_TREE_ENV] = before;
        }
        expect(Object.keys(seen)).toHaveLength(3);
        for (const options of Object.values(seen))
            expect(options.env).not.toHaveProperty(CHECKED_TREE_ENV);
    });
});

describe('hookMaySkip', () => {
    it.each([
        ['no tree was handed over', undefined, false],
        ['an empty one was', '', false],
    ])('runs the check without reading its own tree when %s', (_, checked, expected) => {
        let read = 0;
        expect(hookMaySkip(checked, () => (read++, TREE))).toBe(expected);
        expect(read).toBe(0);
    });

    it.each([
        ['matches', TREE, true],
        ['differs', 'b'.repeat(40), false],
        ['cannot be read', undefined, false],
    ])('reads its own tree when one was handed over: it %s', (_, own, expected) => {
        expect(hookMaySkip(TREE, () => own)).toBe(expected);
    });
});

describe('readCommitTree', () => {
    it('gives up when git add fails, without writing a tree', () => {
        const calls: string[] = [];
        const tree = readCommitTree(['a.ts'], (_cmd, args) => {
            calls.push(args[0] ?? '');
            return { status: args[0] === 'add' ? 128 : 0, stdout: TREE };
        });
        expect(tree).toBeUndefined();
        expect(calls).toEqual(['rev-parse', 'read-tree', 'add']);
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
            Object.entries(env).filter(
                ([k]) => (!k.startsWith('GIT_') || keep.includes(k)) && k !== CHECKED_TREE_ENV,
            ),
        );
    const dirs: string[] = [];
    afterEach(() => {
        for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
    });

    function emptyRepo() {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-and-commit-test-'));
        dirs.push(dir);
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
        const readTree = (paths: readonly string[]) =>
            readCommitTree(paths, (cmd, args, options) =>
                spawnSync(cmd, args, {
                    ...options,
                    cwd: dir,
                    env: outsideGit(options.env ?? {}, ['GIT_INDEX_FILE']),
                }),
            );
        return { dir, git, readTree };
    }

    function repo() {
        const { dir, git, readTree } = emptyRepo();
        const hooks = path.join(dir, '.hooks');
        fs.mkdirSync(hooks);
        const marker = path.join(dir, '.hook-exit');
        fs.writeFileSync(
            path.join(hooks, 'pre-commit'),
            `#!/bin/sh\n"${process.execPath}" "${TOOL}" --tree-checked; echo $? > "${marker}"\n`,
            { mode: 0o755 },
        );
        git(['config', 'core.hooksPath', hooks]);
        fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
        fs.writeFileSync(path.join(dir, 'b.txt'), 'one\n');
        git(['add', 'a.txt', 'b.txt']);
        git(['commit', '-q', '-m', 'init']);
        fs.writeFileSync(path.join(dir, 'c.txt'), 'not committed\n');
        /* the hook's exit for the next commit: throws when the hook never ran */
        const commitHookExit = (args: string[], env: Record<string, string> = {}) => {
            fs.rmSync(marker, { force: true });
            git(['commit', '-q', ...args], env);
            return fs.readFileSync(marker, 'utf8').trim();
        };
        return { dir, git, readTree, commitHookExit };
    }

    it('skips for the tree read before the check, and runs for a plain commit', () => {
        const { dir, git, readTree, commitHookExit } = repo();
        fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
        fs.writeFileSync(path.join(dir, 'd.txt'), 'new\n');
        fs.rmSync(path.join(dir, 'b.txt'));
        const paths = ['a.txt', 'b.txt', 'd.txt'];
        const tree = readTree(paths);
        expect(tree).toMatch(/^[0-9a-f]{40}$/);
        /* read in a throwaway index: nothing staged in the real one */
        expect(git(['diff', '--cached', '--name-only'])).toBe('');
        git(['add', '--', ...paths]);
        const env = { [CHECKED_TREE_ENV]: tree ?? '' };
        expect(commitHookExit(['-m', 'x', '--', ...paths], env)).toBe('0');
        expect(git(['ls-files'])).toBe('a.txt\nd.txt\n');

        fs.writeFileSync(path.join(dir, 'a.txt'), 'three\n');
        expect(commitHookExit(['-m', 'plain', '--', 'a.txt'])).toBe('1');
    }, 20_000);

    /* a new plugin repo's first commit: there is no HEAD to read the tree from. Why: on
     * 2026-12-14 gameslate-gamecube's first check-and-commit handed over no tree, so the hook ran
     * the whole check again inside git commit */
    it("skips for the tree of a repository's first commit", () => {
        const { dir, git, readTree } = emptyRepo();
        const marker = path.join(dir, '.hook-exit');
        const hooks = path.join(dir, '.hooks');
        fs.mkdirSync(hooks);
        fs.writeFileSync(
            path.join(hooks, 'pre-commit'),
            `#!/bin/sh\n"${process.execPath}" "${TOOL}" --tree-checked; echo $? > "${marker}"\n`,
            { mode: 0o755 },
        );
        git(['config', 'core.hooksPath', hooks]);
        fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
        const tree = readTree(['a.txt']);
        expect(tree).toMatch(/^[0-9a-f]{40}$/);
        git(['add', 'a.txt']);
        git(['commit', '-q', '-m', 'first', '--', 'a.txt'], { [CHECKED_TREE_ENV]: tree ?? '' });
        expect(fs.readFileSync(marker, 'utf8').trim()).toBe('0');
    }, 20_000);

    it('runs when a committed file changed after the tree was read', () => {
        const { dir, readTree, commitHookExit } = repo();
        fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
        const tree = readTree(['a.txt']);
        fs.writeFileSync(path.join(dir, 'a.txt'), 'edited during the check\n');
        const env = { [CHECKED_TREE_ENV]: tree ?? '' };
        expect(commitHookExit(['-m', 'x', '--', 'a.txt'], env)).toBe('1');
    }, 20_000);

    it('commits a removal already staged, beside an edit and a new file', () => {
        const { dir, git, readTree } = repo();
        git(['rm', '-q', 'b.txt']);
        fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
        fs.writeFileSync(path.join(dir, 'd.txt'), 'new\n');
        const run = (cmd: string, args: readonly string[], env: Record<string, string> = {}) =>
            cmd === 'yarn'
                ? 0
                : (spawnSync(cmd, [...GIT_CONFIG, ...GIT_CONFIG_SIGN, ...args], {
                      cwd: dir,
                      env: { ...outsideGit(process.env), ...env },
                  }).status ?? 1);
        const paths = ['a.txt', 'b.txt', 'd.txt'];
        const onDisk = (p: string) => fs.existsSync(path.join(dir, p));
        expect(checkAndCommit({ message: 'x', paths }, run, readTree, onDisk)).toEqual({
            committed: true,
        });
        expect(git(['ls-files'])).toBe('a.txt\nd.txt\n');
        expect(git(['status', '--short', '--untracked-files=no'])).toBe('');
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
