import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { changedSince, reviewsOf } from '../tools/pr-review-scope.mjs';

/* a pre-commit hook sets GIT_*, which would point these calls at the outer repo */
const outsideGit = {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
};

const LINES = Array.from({ length: 30 }, (_, i) => `line ${i}`);

/** A repo with a PR branch touching two files, and `main` moved on in one of them. */
function withPr(
    check: (repo: {
        git: (...args: string[]) => string;
        commit: (files: Record<string, string>) => string;
    }) => void,
): void {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-scope-'));
    const git = (...args: string[]) =>
        execFileSync('git', ['-C', dir, ...args], { env: outsideGit, encoding: 'utf8' });
    const commit = (files: Record<string, string>) => {
        for (const [file, text] of Object.entries(files))
            fs.writeFileSync(path.join(dir, file), text);
        git('add', '--all');
        git('commit', '-qm', 'change');
        return git('rev-parse', 'HEAD').trim();
    };
    try {
        git('init', '-q', '-b', 'main');
        commit({ 'shared.txt': LINES.join('\n'), 'other.txt': 'main\n' });
        git('checkout', '-qb', 'pr');
        check({ git, commit });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

const prChange = LINES.map((l, i) => (i === 25 ? 'the PR wrote this' : l)).join('\n');

describe('what the next review of a PR reads', () => {
    it('is only the files the author changed since the last review', () => {
        withPr(({ git, commit }) => {
            const reviewed = commit({ 'shared.txt': prChange, 'new.txt': 'one\n' });
            const head = commit({ 'new.txt': 'two\n' });
            expect(changedSince(git, 'main', reviewed, head)).toEqual(['new.txt']);
        });
    });

    it('is nothing when the head only merged main, even into a file the PR changes', () => {
        withPr(({ git, commit }) => {
            const reviewed = commit({ 'shared.txt': prChange });
            git('checkout', '-q', 'main');
            const moved = ['a new first line', ...LINES].join('\n');
            commit({ 'shared.txt': moved, 'other.txt': 'main moved\n' });
            git('checkout', '-q', 'pr');
            git('merge', '-q', '--no-edit', 'main');
            const head = git('rev-parse', 'HEAD').trim();
            expect(head).not.toBe(reviewed);
            expect(changedSince(git, 'main', reviewed, head)).toEqual([]);
        });
    });

    it('lists a file whose change was taken back', () => {
        withPr(({ git, commit }) => {
            const reviewed = commit({ 'shared.txt': prChange, 'new.txt': 'one\n' });
            const head = commit({ 'shared.txt': LINES.join('\n') });
            expect(changedSince(git, 'main', reviewed, head)).toEqual(['shared.txt']);
        });
    });
});

describe('the rounds a PR has had', () => {
    it('counts the heads we reviewed, not the comments about them', () => {
        expect(
            reviewsOf([
                'Review (lead session) of a1b2c3d4e5f6: changes needed (2 findings)\n\n1. x',
                'Blind pass (lead session) on a1b2c3d4e5f6: met',
                'Re-review (lead session) of a1b2c3d4e5f6: changes needed (1 finding)',
                '1: fixed in e4f5a6b8c9d0',
                'Re-review (lead session) of e4f5a6b8c9d0: ready',
            ]),
        ).toEqual({ rounds: 2, last: 'e4f5a6b8c9d0' });
    });

    it('has none before the first review', () => {
        expect(reviewsOf(['Looks good'])).toEqual({ rounds: 0, last: null });
    });
});
