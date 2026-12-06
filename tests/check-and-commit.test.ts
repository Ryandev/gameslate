import { describe, expect, it } from 'vitest';
import { checkAndCommit, parseArgs } from '../tools/check-and-commit.mjs';

/* records each command; answers with the status given for its program and first argument */
function runner(statuses: Record<string, number>) {
    const calls: string[] = [];
    const run = (cmd: string, args: readonly string[]) => {
        calls.push([cmd, ...args].join(' '));
        return statuses[`${cmd} ${args[0]}`] ?? 0;
    };
    return { calls, run };
}

const commit = { message: 'test(x): y', paths: ['a.ts', 'b.ts'] };

describe('checkAndCommit', () => {
    it.each([
        ['the check fails', { 'yarn check': 1 }, 'yarn check exited 1: nothing committed'],
        [
            'the check is killed (129)',
            { 'yarn check': 129 },
            'yarn check exited 129: nothing committed',
        ],
    ])('commits nothing when %s', (_, statuses, reason) => {
        const { calls, run } = runner(statuses);
        expect(checkAndCommit(commit, run)).toEqual({ committed: false, reason });
        expect(calls).toEqual(['yarn check']);
    });

    it('commits nothing when git add fails', () => {
        const { calls, run } = runner({ 'git add': 128 });
        expect(checkAndCommit(commit, run)).toEqual({
            committed: false,
            reason: 'git add exited 128: nothing committed',
        });
        expect(calls).toEqual(['yarn check', 'git add -- a.ts b.ts']);
    });

    it('after a passing check, commits only the named paths', () => {
        const { calls, run } = runner({});
        expect(checkAndCommit(commit, run)).toEqual({ committed: true });
        expect(calls).toEqual([
            'yarn check',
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
