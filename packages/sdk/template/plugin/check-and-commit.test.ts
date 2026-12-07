import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { checkAndCommit, exitStatus, parseArgs } from '../tools/check-and-commit.mjs';

/*
 * The same file is the core's `tests/check-and-commit.test.ts` and the plugin template's
 * `plugin/check-and-commit.test.ts`; the template test fails when they differ.
 */

/* records each command; answers with the status given for the command line it starts with */
function runner(statuses: Record<string, number>) {
    const calls: string[] = [];
    const run = (cmd: string, args: readonly string[]) => {
        const line = [cmd, ...args].join(' ');
        calls.push(line);
        return Object.entries(statuses).find(([start]) => line.startsWith(start))?.[1] ?? 0;
    };
    return { calls, run };
}

const commit = { message: 'test(x): y', paths: ['a.ts', 'b.ts'] };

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
        expect(checkAndCommit(commit, run)).toEqual({ committed: false, reason });
        expect(calls).toEqual(['yarn run check']);
    });

    it('commits nothing when git add fails', () => {
        const { calls, run } = runner({ 'git add': 128 });
        expect(checkAndCommit(commit, run)).toEqual({
            committed: false,
            reason: 'git add exited 128: nothing committed',
        });
        expect(calls).toEqual(['yarn run check', 'git add -- a.ts b.ts']);
    });

    it('after a passing check, commits only the named paths', () => {
        const { calls, run } = runner({});
        expect(checkAndCommit(commit, run)).toEqual({ committed: true });
        expect(calls).toEqual([
            'yarn run check',
            'git add -- a.ts b.ts',
            'git commit -m test(x): y -- a.ts b.ts',
        ]);
    });

    it('reports a failed commit', () => {
        const { run } = runner({ 'git commit': 1 });
        expect(checkAndCommit(commit, run)).toEqual({
            committed: false,
            reason: 'git commit exited 1',
        });
    });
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
