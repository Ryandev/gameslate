import { spawn, spawnSync, type SpawnSyncOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
    CHECKED_TREE_ENV,
    COMMIT_PATHS_ENV,
    UNTOLD_CHANGE,
    WORKER_ENV,
    checkAndCommit,
    exitStatus,
    hookMaySkip,
    inheritedRunner,
    isWorker,
    parseArgs,
    readCommitTree,
    readHead,
    shouldSupervise,
    treeWasChecked,
    unknownPathProblem,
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
/* the tool started in a temporary repo checks there, never on the PC, whatever this shell says */
const localOnly = (env: NodeJS.ProcessEnv) =>
    Object.fromEntries(Object.entries(env).filter(([k]) => k !== 'MABEL_CHECK_REMOTE'));
const TREE = 'a'.repeat(40);
const noTree = () => undefined;
const allOnDisk = () => true;
const noHead = () => undefined;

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
        expect(
            checkAndCommit(commit, run, { readTree: noTree, readHead: noHead }, allOnDisk),
        ).toEqual({
            committed: false,
            reason,
        });
        expect(calls).toEqual(['yarn run check']);
    });

    it('tells the check the paths it will commit, so a lint of tracked files lints new ones too', () => {
        const { envs, run } = runner({});
        checkAndCommit(commit, run, { readTree: noTree, readHead: noHead }, allOnDisk);
        expect(envs['yarn run check']).toEqual({ [COMMIT_PATHS_ENV]: 'a.ts\nb.ts' });
    });

    it('commits nothing when git add fails', () => {
        const { calls, run } = runner({ 'git add': 128 });
        expect(
            checkAndCommit(commit, run, { readTree: noTree, readHead: noHead }, allOnDisk),
        ).toEqual({
            committed: false,
            reason: 'git add exited 128: nothing committed',
        });
        expect(calls).toEqual(['yarn run check', 'git add -- a.ts b.ts']);
    });

    it('after a passing check, commits only the named paths', () => {
        const { calls, run } = runner({});
        expect(
            checkAndCommit(commit, run, { readTree: noTree, readHead: noHead }, allOnDisk),
        ).toEqual({ committed: true });
        expect(calls).toEqual([
            'yarn run check',
            'git add -- a.ts b.ts',
            'git commit -m test(x): y -- a.ts b.ts',
        ]);
    });

    it('reports a failed commit', () => {
        const { run } = runner({ 'git commit': 1 });
        expect(
            checkAndCommit(commit, run, { readTree: noTree, readHead: noHead }, allOnDisk),
        ).toEqual({
            committed: false,
            reason: 'git commit exited 1',
        });
    });
});

describe('checkAndCommit with files edited during the check', () => {
    it('commits nothing when the tree to commit changed while the check ran', () => {
        const { calls, run } = runner({});
        const trees = ['a'.repeat(40), 'b'.repeat(40)];
        expect(
            checkAndCommit(
                commit,
                run,
                { readTree: () => trees.shift(), readHead: noHead },
                allOnDisk,
            ),
        ).toEqual({
            committed: false,
            reason: UNTOLD_CHANGE,
        });
        expect(calls).toEqual(['yarn run check']);
    });

    /* another agent committed to the branch during the check: the named files are as checked,
     * so the message mustn't blame them (2026-12-17) */
    it('commits nothing, and says HEAD moved, when only HEAD moved during the check', () => {
        let head = 'h1';
        const { calls, run } = runner({});
        const moving = (cmd: string, args: readonly string[], env?: Record<string, string>) => {
            if (cmd === 'yarn') head = 'h2';
            return run(cmd, args, env);
        };
        const readTree = (_paths: readonly string[], base?: string) =>
            (base ?? head) === 'h1' ? TREE : 'b'.repeat(40);
        const result = checkAndCommit(
            commit,
            moving,
            { readTree: readTree, readHead: () => head },
            allOnDisk,
        );
        expect(result).toEqual({
            committed: false,
            reason:
                'HEAD moved during the check (h1 to h2), by commits made elsewhere; the named ' +
                'files are unchanged, but the commit would join them to a tree the check never ' +
                'saw: nothing committed. Run it again to check them on the new HEAD.',
        });
        expect(calls).toEqual(['yarn run check']);
    });

    /* a git failure after the check mustn't read as HEAD moving to nowhere */
    it("says it can't tell when HEAD can't be read after the check", () => {
        let head: string | undefined = 'h1';
        const { run } = runner({});
        const failing = (cmd: string, args: readonly string[], env?: Record<string, string>) => {
            if (cmd === 'yarn') head = undefined;
            return run(cmd, args, env);
        };
        const trees = [TREE, 'b'.repeat(40)];
        const readTree = () => trees.shift();
        expect(
            checkAndCommit(
                commit,
                failing,
                { readTree: readTree, readHead: () => head },
                allOnDisk,
            ),
        ).toEqual({
            committed: false,
            reason: UNTOLD_CHANGE,
        });
    });

    it('blames the files when they changed too, though HEAD moved', () => {
        let head = 'h1';
        let edited = false;
        const { run } = runner({});
        const moving = (cmd: string, args: readonly string[], env?: Record<string, string>) => {
            if (cmd === 'yarn') [head, edited] = ['h2', true];
            return run(cmd, args, env);
        };
        const readTree = (_paths: readonly string[], base?: string) =>
            `${base ?? head}${edited ? 'e' : ''}`.padEnd(40, '0');
        expect(
            checkAndCommit(commit, moving, { readTree: readTree, readHead: () => head }, allOnDisk),
        ).toEqual({
            committed: false,
            reason: 'the named files changed during the check: nothing committed',
        });
    });

    it('commits when the tree is the one checked', () => {
        const { run } = runner({});
        expect(
            checkAndCommit(
                commit,
                run,
                { readTree: () => 'a'.repeat(40), readHead: noHead },
                allOnDisk,
            ),
        ).toEqual({
            committed: true,
        });
    });
});

describe('checkAndCommit with a deleted path', () => {
    it('adds only the paths on disk, and commits the deleted one too', () => {
        const { calls, run } = runner({});
        expect(
            checkAndCommit(commit, run, { readTree: noTree, readHead: noHead }, p => p !== 'b.ts'),
        ).toEqual({
            committed: true,
        });
        expect(calls).toEqual([
            'yarn run check',
            'git add -- a.ts',
            'git commit -m test(x): y -- a.ts b.ts',
        ]);
    });

    it('runs no git add when every path is deleted', () => {
        const { calls, run } = runner({});
        expect(
            checkAndCommit(commit, run, { readTree: noTree, readHead: noHead }, () => false),
        ).toEqual({
            committed: true,
        });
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
        expect(
            checkAndCommit(commit, logged, { readTree: readTree, readHead: noHead }, allOnDisk),
        ).toEqual({
            committed: true,
        });
        expect(order[0]).toBe('readTree a.ts b.ts');
        expect(calls[2]).toBe('git commit -m test(x): y -- a.ts b.ts');
        expect(envs['git commit -m test(x): y -- a.ts b.ts']).toEqual({ [CHECKED_TREE_ENV]: TREE });
        /* the check gets the paths it lints, never the tree */
        expect(envs['yarn run check']).toEqual({ [COMMIT_PATHS_ENV]: 'a.ts\nb.ts' });
    });

    it('passes no tree when it could not read one, so the hook runs in full', () => {
        const { envs, run } = runner({});
        checkAndCommit(commit, run, { readTree: noTree, readHead: noHead }, allOnDisk);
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
            expect(
                checkAndCommit(commit, run, { readTree: noTree, readHead: noHead }, allOnDisk),
            ).toEqual({
                committed: true,
            });
        } finally {
            if (before === undefined) delete process.env[CHECKED_TREE_ENV];
            else process.env[CHECKED_TREE_ENV] = before;
        }
        expect(Object.keys(seen)).toHaveLength(3);
        for (const options of Object.values(seen))
            expect(options.env).not.toHaveProperty(CHECKED_TREE_ENV);
    });

    /* the check's tests start this tool in temporary repos: they must not push to the PC */
    it('REMOTE-02: passes no MABEL_CHECK_REMOTE to the check, git add or git commit', () => {
        const seen: SpawnSyncOptions[] = [];
        const run = inheritedRunner((_cmd, _args, options) => {
            seen.push(options);
            return { status: 0 };
        });
        const before = process.env.MABEL_CHECK_REMOTE;
        process.env.MABEL_CHECK_REMOTE = '1';
        try {
            run('yarn', ['run', 'check']);
        } finally {
            if (before === undefined) delete process.env.MABEL_CHECK_REMOTE;
            else process.env.MABEL_CHECK_REMOTE = before;
        }
        expect(seen[0]?.env).not.toHaveProperty('MABEL_CHECK_REMOTE');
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

describe('readHead', () => {
    it.each([
        ['the commit', { status: 0, stdout: `${TREE}\n` }, TREE],
        ['nothing before the first commit', { status: 1, stdout: '' }, undefined],
    ])('gives %s', (_, result, expected) => {
        expect(readHead(() => result)).toBe(expected);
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
        const readTree = (paths: readonly string[], base?: string) =>
            readCommitTree(
                paths,
                (cmd, args, options) =>
                    spawnSync(cmd, args, {
                        ...options,
                        cwd: dir,
                        env: outsideGit(options.env ?? {}, ['GIT_INDEX_FILE']),
                    }),
                base,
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
     * 2026-12-14 mabelguide-gamecube's first check-and-commit handed over no tree, so the hook ran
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

    it('refuses, saying HEAD moved, when another commit lands during the check', () => {
        const { dir, git, readTree } = repo();
        const head = () =>
            readHead((cmd, args, options) =>
                spawnSync(cmd, args, { ...options, cwd: dir, env: outsideGit(process.env) }),
            );
        const before = head();
        fs.writeFileSync(path.join(dir, 'a.txt'), 'mine\n');
        /* the check: meanwhile another agent commits b.txt, a path this commit doesn't name */
        const run = (cmd: string) => {
            if (cmd !== 'yarn') return 1;
            fs.writeFileSync(path.join(dir, 'b.txt'), 'theirs\n');
            git(['commit', '-q', '--no-verify', '-m', 'theirs', '--', 'b.txt']);
            return 0;
        };
        const result = checkAndCommit(
            { message: 'x', paths: ['a.txt'] },
            run,
            { readTree: readTree, readHead: head },
            () => true,
        );
        const after = head();
        expect(after).not.toBe(before);
        expect(result).toEqual({
            committed: false,
            reason: expect.stringMatching(
                `^HEAD moved during the check \\(${before?.slice(0, 8)} to ${after?.slice(0, 8)}\\)`,
            ),
        });
        expect(git(['log', '--format=%s'])).toBe('theirs\ninit\n');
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
        expect(
            checkAndCommit(
                { message: 'x', paths },
                run,
                { readTree: readTree, readHead: noHead },
                onDisk,
            ),
        ).toEqual({
            committed: true,
        });
        expect(git(['ls-files'])).toBe('a.txt\nd.txt\n');
        expect(git(['status', '--short', '--untracked-files=no'])).toBe('');
    }, 20_000);
});

describe('parseArgs', () => {
    it.each([
        [['-m', 'msg', 'a.ts'], { message: 'msg', paths: ['a.ts'], remote: false }],
        [['a.ts', '-m', 'msg', 'b.ts'], { message: 'msg', paths: ['a.ts', 'b.ts'], remote: false }],
        [['a.ts'], 'a commit message is required: -m "<message>"'],
        [['-m'], 'usage: check-and-commit -m "<message>" <path>...'],
        [['-m', 'msg'], 'name the paths to commit: never the whole tree in a shared repo'],
    ])('%j', (argv, expected) => {
        expect(parseArgs(argv)).toEqual(expected);
    });

    it.each([['a\nb'], ['a.ts\r\nb.ts'], ['\na.ts']])(
        'COMMIT-01: refuses the path %j, which holds a newline, and says to use xargs -a',
        bad => {
            const problem = parseArgs(['-m', 'msg', 'ok.ts', bad]);
            expect(typeof problem).toBe('string');
            expect(problem).toContain('newline');
            expect(problem).toContain('xargs -a <file>');
        },
    );

    it('COMMIT-01: exits non-zero without starting the check for a path with a newline', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cac-newline-'));
        try {
            const marker = path.join(dir, 'yarn-ran');
            const bin = path.join(dir, 'bin');
            fs.mkdirSync(bin);
            /* a yarn that records it was started */
            fs.writeFileSync(path.join(bin, 'yarn'), `#!/bin/sh\ntouch '${marker}'\n`, {
                mode: 0o755,
            });
            const tool = fileURLToPath(new URL('../tools/check-and-commit.mjs', import.meta.url));
            const run = spawnSync(process.execPath, [tool, '-m', 'msg', 'a.ts\nb.ts'], {
                cwd: dir,
                encoding: 'utf8',
                env: {
                    ...localOnly(process.env),
                    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
                },
            });
            expect(run.status).not.toBe(0);
            expect(run.stderr).toContain('newline');
            expect(fs.existsSync(marker)).toBe(false);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('unknownPathProblem', () => {
    it('COMMIT-02: names the first path nothing knows', () => {
        const known = (p: string) => p === 'a.ts';
        const problem = unknownPathProblem(['a.ts', 'typo.ts', 'other.ts'], known);
        expect(problem).toContain('"typo.ts"');
        expect(problem).not.toContain('other.ts');
    });

    it('COMMIT-02: has no problem when every path is known', () => {
        expect(unknownPathProblem(['a.ts', 'b.ts'], () => true)).toBeUndefined();
    });
});

describe('a path that names no file', () => {
    /* a repository with a.txt and b.txt committed; yarn is a stub that records it started and fails */
    function setup() {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cac-pathspec-'));
        const bin = path.join(dir, 'bin');
        const repo = path.join(dir, 'repo');
        fs.mkdirSync(bin);
        fs.mkdirSync(repo);
        const marker = path.join(dir, 'yarn-ran');
        fs.writeFileSync(path.join(bin, 'yarn'), `#!/bin/sh\ntouch '${marker}'\nexit 1\n`, {
            mode: 0o755,
        });
        const env: Record<string, string | undefined> = {
            ...localOnly(process.env),
            PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        };
        for (const name of Object.keys(env)) if (name.startsWith('GIT_')) delete env[name];
        /* the tool refuses an identity .mailmap doesn't declare (IDENT-06): declare this one */
        Object.assign(env, {
            GIT_AUTHOR_NAME: 't',
            GIT_AUTHOR_EMAIL: 't@t',
            GIT_COMMITTER_NAME: 't',
            GIT_COMMITTER_EMAIL: 't@t',
        });
        fs.writeFileSync(path.join(repo, '.mailmap'), 't <t@t>\n');
        const git = (...args: string[]) =>
            spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
                cwd: repo,
                encoding: 'utf8',
                env,
            });
        git('init', '-q');
        fs.writeFileSync(path.join(repo, 'a.txt'), 'a');
        fs.writeFileSync(path.join(repo, 'b.txt'), 'b');
        git('add', 'a.txt', 'b.txt');
        git('commit', '-q', '-m', 'init');
        const tool = fileURLToPath(new URL('../tools/check-and-commit.mjs', import.meta.url));
        const tryCommit = (...paths: string[]) =>
            spawnSync(process.execPath, [tool, '-m', 'msg', ...paths], {
                cwd: repo,
                encoding: 'utf8',
                env,
            });
        return { dir, repo, marker, git, tryCommit };
    }

    it('COMMIT-02: is refused by name before the check starts, and nothing is committed', () => {
        const { dir, marker, git, tryCommit } = setup();
        try {
            const head = git('rev-parse', 'HEAD').stdout;
            const run = tryCommit('a.txt', 'typo.txt');
            expect(run.status).not.toBe(0);
            expect(run.stderr).toContain('typo.txt');
            expect(fs.existsSync(marker)).toBe(false);
            expect(git('rev-parse', 'HEAD').stdout).toBe(head);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }, 20_000);

    it('COMMIT-02: a file deleted and staged, or deleted and still in the index, is not refused', () => {
        const { dir, repo, marker, git, tryCommit } = setup();
        try {
            git('rm', '-q', 'a.txt');
            fs.rmSync(path.join(repo, 'b.txt'));
            const run = tryCommit('a.txt', 'b.txt');
            /* it got as far as the check, which the stub fails */
            expect(fs.existsSync(marker)).toBe(true);
            expect(run.stderr).toContain('yarn run check exited 1');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }, 20_000);

    it('COMMIT-02: an ignored file on disk is refused by name, unless it is tracked', () => {
        const { dir, repo, marker, git, tryCommit } = setup();
        try {
            fs.writeFileSync(path.join(repo, '.gitignore'), '*.log\n');
            fs.writeFileSync(path.join(repo, 'x.log'), 'x');
            fs.writeFileSync(path.join(repo, 't.log'), 't');
            git('add', '-f', 't.log');
            const run = tryCommit('x.log');
            expect(run.status).not.toBe(0);
            expect(run.stderr).toContain('x.log');
            expect(run.stderr).toContain('ignored');
            expect(fs.existsSync(marker)).toBe(false);
            /* tracked though ignored: not refused, reaches the check */
            const tracked = tryCommit('t.log');
            expect(fs.existsSync(marker)).toBe(true);
            expect(tracked.stderr).toContain('yarn run check exited 1');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }, 20_000);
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

describe('bad arguments with another check holding the machine', () => {
    const TOOL = fileURLToPath(new URL('../tools/check-and-commit.mjs', import.meta.url));
    /* a live marker (this test's own pid) that started first: a tool that waited would sit */
    const runTool = (...toolArgs: string[]) => {
        const quietDir = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-args-quiet-'));
        try {
            fs.chmodSync(quietDir, 0o700);
            fs.writeFileSync(
                path.join(quietDir, `${process.pid}.json`),
                JSON.stringify({
                    pid: process.pid,
                    procStart: null,
                    startedAt: 0,
                    command: 'a full check',
                    cwd: '/home/user/x',
                }),
            );
            const env: NodeJS.ProcessEnv = { ...process.env, MABEL_QUIET_DIR: quietDir };
            delete env.MABEL_QUIET_HOLDER;
            return spawnSync(process.execPath, [TOOL, ...toolArgs], {
                env,
                encoding: 'utf8',
                timeout: 20_000,
            });
        } finally {
            fs.rmSync(quietDir, { recursive: true, force: true });
        }
    };

    it('COMMIT-03: -F (no such option) is refused at once, with no wait', () => {
        const noMessage = runTool('-F', 'message.txt', 'package.json');
        expect(noMessage.signal).toBeNull();
        expect(noMessage.status).toBe(2);
        expect(noMessage.stderr).toContain('a commit message is required');
        const withMessage = runTool('-m', 'x', '-F', 'message.txt', 'package.json');
        expect(withMessage.signal).toBeNull();
        expect(withMessage.status).toBe(2);
        expect(withMessage.stderr).toContain('-F');
    }, 30_000);
});

describe('shouldSupervise', () => {
    const local = parseArgs(['-m', 'x', 'a.ts']);
    const remote = parseArgs(['--remote', '-m', 'x', 'a.ts']);

    it('COMMIT-06: a local run supervises, so a stop reaches its check', () => {
        expect(shouldSupervise(local, {})).toBe(true);
    });

    it('COMMIT-07: a remote run, by flag or by MABEL_CHECK_REMOTE, is left as it was', () => {
        expect(shouldSupervise(remote, {})).toBe(false);
        expect(shouldSupervise(local, { MABEL_CHECK_REMOTE: '1' })).toBe(false);
    });

    it.each([
        ['darwin', true],
        ['linux', true],
        ['win32', false],
    ] as const)('COMMIT-06: on %s a local run supervises: %s', (platform, supervises) => {
        expect(shouldSupervise(local, {}, platform)).toBe(supervises);
    });

    it('COMMIT-06: the worker, and a bad command line, do not supervise again', () => {
        expect(shouldSupervise(local, { [WORKER_ENV]: '4321' }, 'linux', 4321)).toBe(false);
        expect(shouldSupervise(parseArgs(['a.ts']), {})).toBe(false);
    });

    it.each([
        ['4321', 4321, true],
        ['4321', 999, false],
        ['1', 4321, false],
        ['1', 1, true],
        ['abc', 4321, false],
        ['', 4321, false],
        ['4321.5', 4321, false],
        [undefined, 4321, false],
    ] as const)(
        'COMMIT-06: the worker is told by its parent: env %s, parent %i is a worker: %s',
        (raw, ppid, worker) => {
            expect(isWorker(raw === undefined ? {} : { [WORKER_ENV]: raw }, ppid)).toBe(worker);
        },
    );

    it('COMMIT-06: a check-and-commit started inside a check, which inherits the env, supervises', () => {
        /* the env names the outer supervisor, not this process's parent */
        expect(shouldSupervise(local, { [WORKER_ENV]: '4321' }, 'linux', 5555)).toBe(true);
    });

    it('COMMIT-06: the check never inherits that it is the worker', () => {
        const seen: Record<string, string | undefined>[] = [];
        const spawn = (_cmd: string, _args: readonly string[], options: SpawnSyncOptions) => {
            seen.push({ ...options.env });
            return { status: 0 };
        };
        const prior = process.env[WORKER_ENV];
        process.env[WORKER_ENV] = '1';
        try {
            inheritedRunner(spawn)('yarn', ['run', 'check']);
        } finally {
            if (prior === undefined) delete process.env[WORKER_ENV];
            else process.env[WORKER_ENV] = prior;
        }
        expect(seen[0]?.[WORKER_ENV]).toBeUndefined();
    });
});

describe('stopping check-and-commit while its check runs (COMMIT-06)', () => {
    const TOOL = fileURLToPath(new URL('../tools/check-and-commit.mjs', import.meta.url));
    const QUIET_TOOL = fileURLToPath(new URL('../tools/wait-for-quiet.mjs', import.meta.url));
    /* a long command with a child of its own; both write their pids to the file named */
    const FAKE =
        'const {spawn}=require("child_process"),fs=require("fs");' +
        'const c=spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore"});' +
        'fs.writeFileSync(process.argv[1],JSON.stringify({pid:process.pid,child:c.pid}));' +
        'setInterval(()=>{},1000)';
    const dirs: string[] = [];
    const pids: number[] = [];
    afterEach(() => {
        /* a failing test never leaves a process: stop each recorded one by its pid */
        for (const pid of pids.splice(0)) {
            try {
                process.kill(pid, 'SIGKILL');
            } catch {
                /* Recovered: it has already ended, which is what is wanted. */
            }
        }
        for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
    });
    const alive = (pid: number) => {
        try {
            process.kill(pid, 0);
            return true;
        } catch {
            /* Recovered: ESRCH is the answer "no such process". */
            return false;
        }
    };
    async function until(what: string, cond: () => boolean, ms = 30_000) {
        const end = Date.now() + ms;
        while (!cond()) {
            if (Date.now() > end) throw new Error(`gave up waiting for ${what}`);
            await new Promise(r => setTimeout(r, 50));
        }
    }
    /* a command that ignores SIGTERM, as does its child; it notes when it was told */
    const STUBBORN =
        'const {spawn}=require("child_process"),fs=require("fs");' +
        'process.on("SIGTERM",()=>fs.writeFileSync(process.argv[1]+".term","x"));' +
        'const c=spawn(process.execPath,["-e","process.on(\'SIGTERM\',()=>{});setInterval(()=>{},1000)"],{stdio:"ignore"});' +
        'fs.writeFileSync(process.argv[1],JSON.stringify({pid:process.pid,child:c.pid}));' +
        'setInterval(()=>{},1000)';

    /* the real chain: this tool, its worker, `yarn run check` as the wait-for-quiet holding the command */
    async function startChain(
        fakeCode: string,
        extraEnv: Record<string, string> = {},
        innerGraceMs?: number,
    ) {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cac-stop-'));
        dirs.push(dir);
        const bin = path.join(dir, 'bin');
        const repo = path.join(dir, 'repo');
        const quiet = path.join(dir, 'quiet');
        const pidFile = path.join(dir, 'fake-pids.txt');
        const workerFile = path.join(dir, 'worker-pid.txt');
        fs.mkdirSync(bin);
        fs.mkdirSync(repo);
        /* the stub is run by the worker, so its parent id is the worker's pid */
        fs.writeFileSync(
            path.join(bin, 'yarn'),
            `#!/bin/sh\necho $PPID > '${workerFile}'\n` +
                /* the inner tool's own grace, which a test may make longer than the supervisor's base */
                (innerGraceMs === undefined ? '' : `export MABEL_STOP_GRACE_MS=${innerGraceMs}\n`) +
                `exec '${process.execPath}' '${QUIET_TOOL}' ` +
                `--max-load 100000 --timeout-min 5 -- '${process.execPath}' -e "$FAKE_CODE" '${pidFile}'\n`,
            { mode: 0o755 },
        );
        const env: Record<string, string | undefined> = {
            ...localOnly(process.env),
            PATH: `${bin}${path.delimiter}${process.env.PATH}`,
            MABEL_QUIET_DIR: quiet,
            FAKE_CODE: fakeCode,
            GIT_AUTHOR_NAME: 't',
            GIT_AUTHOR_EMAIL: 't@t',
            GIT_COMMITTER_NAME: 't',
            GIT_COMMITTER_EMAIL: 't@t',
            ...extraEnv,
        };
        delete env.MABEL_QUIET_HOLDER;
        for (const name of Object.keys(env)) if (name.startsWith('GIT_DIR')) delete env[name];
        fs.writeFileSync(path.join(repo, '.mailmap'), 't <t@t>\n');
        fs.writeFileSync(path.join(repo, 'a.txt'), 'a');
        const git = (...args: string[]) =>
            spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
                cwd: repo,
                encoding: 'utf8',
                env,
            });
        git('init', '-q');
        git('add', 'a.txt', '.mailmap');
        git('commit', '-q', '-m', 'init');
        const head = git('rev-parse', 'HEAD').stdout;
        fs.writeFileSync(path.join(repo, 'a.txt'), 'changed');

        const tool = spawn(process.execPath, [TOOL, '-m', 'msg', 'a.txt'], {
            cwd: repo,
            env,
            stdio: 'ignore',
        });
        if (tool.pid !== undefined) pids.push(tool.pid);
        const ended = new Promise<number | null>(resolve => tool.on('exit', code => resolve(code)));
        await until(
            'the fake check',
            () => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8').endsWith('}'),
        );
        const parsed: unknown = JSON.parse(fs.readFileSync(pidFile, 'utf8'));
        /* the fake wrote it, in this shape */
        const fake = parsed as { pid: number; child: number };
        const held = fs.readdirSync(quiet).filter(f => f.endsWith('.json'));
        expect(held).toHaveLength(1);
        const holder = Number(held[0]?.replace('.json', ''));
        const worker = Number(fs.readFileSync(workerFile, 'utf8'));
        /* every process the chain made is stopped by its recorded pid if a test leaves it */
        pids.push(fake.pid, fake.child, holder, worker);
        return { tool, ended, quiet, git, head, fake, holder, worker };
    }

    it.each([
        ['SIGTERM', 143],
        ['SIGINT', 130],
        ['SIGHUP', 129],
    ] as const)(
        'COMMIT-06: %s stops the check, what it started and its marker, and commits nothing',
        async (signal, status) => {
            const chain = await startChain(FAKE);
            chain.tool.kill(signal);
            expect(await chain.ended).toBe(status);
            await until(
                'everything it started to end',
                () => ![chain.fake.pid, chain.fake.child, chain.holder, chain.worker].some(alive),
            );
            expect(fs.readdirSync(chain.quiet).filter(f => f.endsWith('.json'))).toEqual([]);
            expect(chain.git('rev-parse', 'HEAD').stdout).toBe(chain.head);
        },
        90_000,
    );

    it('COMMIT-09: a check whose command ignores SIGTERM is gone after both layers escalate', async () => {
        /* the outer base is 1 s and the inner grace 3 s: the outer must wait for the inner kill */
        const chain = await startChain(STUBBORN, { MABEL_STOP_GRACE_MS: '1000' }, 3000);
        chain.tool.kill('SIGTERM');
        expect(await chain.ended).toBe(143);
        await until(
            'everything it started to end',
            () => ![chain.fake.pid, chain.fake.child, chain.holder, chain.worker].some(alive),
        );
        expect(chain.git('rev-parse', 'HEAD').stdout).toBe(chain.head);
    }, 90_000);

    it('COMMIT-04, COMMIT-09: a second signal reaches the command through both layers, a stubborn leaf included', async () => {
        /* both graces are long: only the second signal can end it in time */
        const chain = await startChain(STUBBORN, { MABEL_STOP_GRACE_MS: '60000' }, 60000);
        chain.tool.kill('SIGTERM');
        await until('the command to be told', () =>
            fs.existsSync(path.join(path.dirname(chain.quiet), 'fake-pids.txt.term')),
        );
        chain.tool.kill('SIGINT');
        expect(await chain.ended).toBe(143);
        await until(
            'everything it started to end, the leaf too',
            () => ![chain.fake.pid, chain.fake.child, chain.holder, chain.worker].some(alive),
        );
        expect(chain.git('rev-parse', 'HEAD').stdout).toBe(chain.head);
    }, 90_000);

    it('COMMIT-06: an env that names another process as the supervisor does not make this one a worker', async () => {
        const chain = await startChain(FAKE, { [WORKER_ENV]: '1' });
        chain.tool.kill('SIGTERM');
        expect(await chain.ended).toBe(143);
        await until(
            'everything it started to end',
            () => ![chain.fake.pid, chain.fake.child, chain.holder, chain.worker].some(alive),
        );
    }, 90_000);

    it('COMMIT-11: a supervisor killed with SIGKILL leaves no worker, check or command running', async () => {
        const chain = await startChain(FAKE, { MABEL_STOP_GRACE_MS: '1000' });
        expect(chain.tool.kill('SIGKILL')).toBe(true);
        await chain.ended;
        await until(
            'everything it started to end',
            () => ![chain.fake.pid, chain.fake.child, chain.holder, chain.worker].some(alive),
        );
        expect(chain.git('rev-parse', 'HEAD').stdout).toBe(chain.head);
    }, 90_000);
});
