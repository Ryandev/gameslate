import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { listOpenPrs, run } from '../tools/criterion-ids.mjs';

/* `tools/criterion-ids.mjs`, SPECID-06 to SPECID-09: ids across main and the open pull requests. */

const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);
const identity = {
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const git = (dir: string, ...args: string[]) =>
    execFileSync('git', ['-C', dir, ...args], {
        encoding: 'utf8',
        env: { ...outsideGit, ...identity },
        stdio: ['ignore', 'pipe', 'pipe'],
    });

const spec = (...lines: string[]) => `# Demo\n\n${lines.join('\n')}\n`;
const write = (clone: string, text: string) => {
    fs.mkdirSync(path.join(clone, 'docs/specs'), { recursive: true });
    fs.writeFileSync(path.join(clone, 'docs/specs/items.md'), text);
};
const commit = (clone: string, message: string) => {
    git(clone, 'add', '-A');
    git(clone, 'commit', '-q', '-m', message);
};

/** A bare origin and a clone on main holding ITEMS-01; returns the clone. */
function repo(): string {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-critids-')));
    dirs.push(root);
    const origin = path.join(root, 'origin.git');
    const clone = path.join(root, 'clone');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'clone', '-q', origin, clone);
    expect(git(clone, 'rev-parse', '--show-toplevel').trim()).toBe(clone);
    git(clone, 'checkout', '-q', '-B', 'main');
    write(clone, spec('- **ITEMS-01** Base.'));
    commit(clone, 'base');
    git(clone, 'push', '-q', 'origin', 'main');
    return clone;
}

/** A branch off main adding the lines, pushed to origin. */
function pushBranch(clone: string, name: string, ...lines: string[]) {
    git(clone, 'checkout', '-q', '-B', name, 'origin/main');
    write(clone, spec('- **ITEMS-01** Base.', ...lines));
    commit(clone, name);
    git(clone, 'push', '-q', 'origin', name);
}

const prs = (...branches: string[]) =>
    JSON.stringify(
        branches.map((branch, index) => ({
            number: 10 + index,
            headRefName: branch,
            isCrossRepository: false,
        })),
    );

/** Two made-up branches, each adding ITEMS-02; "other" is open pull request #10, "mine" is #11. */
function twoBranches(): string {
    const clone = repo();
    pushBranch(clone, 'other', '- **ITEMS-02** Theirs.');
    pushBranch(clone, 'mine', '- **ITEMS-02** Mine.');
    git(clone, 'fetch', '-q', 'origin');
    return clone;
}

describe('criterion-ids', () => {
    it('SPECID-06: free skips ids an open pull request took', () => {
        const clone = repo();
        pushBranch(clone, 'other', '- **ITEMS-02** Theirs.');
        git(clone, 'checkout', '-q', '-B', 'mine', 'origin/main');
        git(clone, 'fetch', '-q', 'origin');
        const result = run(['free', 'ITEMS', '2'], { root: clone, ask: () => prs('other') });
        expect(result.status).toBe(0);
        expect(result.stdout.split('\n')).toEqual(['ITEMS-03', 'ITEMS-04']);
        expect(run(['free', 'NEW'], { root: clone, ask: () => prs('other') }).stdout).toBe(
            'NEW-01',
        );
    });

    it('SPECID-06: free also skips an id main took since this branch forked', () => {
        const clone = repo();
        git(clone, 'checkout', '-q', '-B', 'mine', 'origin/main');
        git(clone, 'checkout', '-q', 'main');
        write(clone, spec('- **ITEMS-01** Base.', '- **ITEMS-02** Main took it.'));
        commit(clone, 'main moves on');
        git(clone, 'push', '-q', 'origin', 'main');
        git(clone, 'checkout', '-q', 'mine');
        const result = run(['free', 'ITEMS'], { root: clone, ask: () => prs() });
        expect(result.stdout).toBe('ITEMS-03');
    });

    it('SPECID-07: check names the other pull request that added the same id', () => {
        const clone = twoBranches();
        const result = run(['check', '--own', 'mine'], {
            root: clone,
            ask: () => prs('other', 'mine'),
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('ITEMS-02 is also added by #10 (other)');
        expect(result.stderr).not.toContain('#11');
    });

    it('SPECID-07: check fails on an id main took after the fork, naming origin/main', () => {
        const clone = repo();
        pushBranch(clone, 'mine', '- **ITEMS-02** Mine.');
        git(clone, 'checkout', '-q', 'main');
        write(clone, spec('- **ITEMS-01** Base.', '- **ITEMS-02** Main took it.'));
        commit(clone, 'main moves on');
        git(clone, 'push', '-q', 'origin', 'main');
        git(clone, 'checkout', '-q', 'mine');
        git(clone, 'fetch', '-q', 'origin');
        const result = run(['check'], { root: clone, ask: () => prs('mine') });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('ITEMS-02 is also added by origin/main');
    });

    it('SPECID-07: check passes when the only other holder is this branch itself, or no one', () => {
        const clone = repo();
        pushBranch(clone, 'mine', '- **ITEMS-02** Mine.');
        git(clone, 'fetch', '-q', 'origin');
        const alone = run(['check'], { root: clone, ask: () => prs('mine') });
        expect(alone.status).toBe(0);
        expect(alone.stderr).toBe('');
        pushBranch(clone, 'other', '- **ITEMS-03** Theirs.');
        git(clone, 'checkout', '-q', 'mine');
        git(clone, 'fetch', '-q', 'origin');
        expect(run(['check'], { root: clone, ask: () => prs('other', 'mine') }).status).toBe(0);
    });

    it('SPECID-07: check ignores a pushed branch that has no open pull request', () => {
        const clone = twoBranches();
        expect(
            run(['check', '--own', 'mine'], { root: clone, ask: () => prs('mine') }).status,
        ).toBe(0);
    });

    it('SPECID-08: GitHub not answering is said, and no id is given or cleared', () => {
        const clone = twoBranches();
        const broken: [string, () => string][] = [
            [
                'fetcher fails',
                () => {
                    throw new Error('gh: not logged in');
                },
            ],
            ['not JSON', () => '<html>502</html>'],
            ['not a list', () => '{"message":"rate limited"}'],
            ['a list of something else', () => '[{"number":"x"}]'],
        ];
        for (const [name, ask] of broken)
            for (const argv of [
                ['free', 'ITEMS'],
                ['check', '--own', 'mine'],
            ]) {
                const result = run(argv, { root: clone, ask });
                expect(result.status, `${name} ${argv[0]}`).toBe(1);
                expect(result.stdout, name).toBe('');
                expect(result.stderr, name).toContain('GitHub did not answer');
            }
        expect(listOpenPrs(() => '[]')).toEqual({ kind: 'answered', prs: [] });
    });

    it('SPECID-09: a pull request that cannot be read is named and fails, never counted as empty', () => {
        const clone = twoBranches();
        const fork = JSON.stringify([
            { number: 42, headRefName: 'theirs', isCrossRepository: true },
            { number: 43, headRefName: 'never-fetched', isCrossRepository: false },
        ]);
        for (const argv of [
            ['free', 'ITEMS'],
            ['check', '--own', 'mine'],
        ]) {
            const result = run(argv, { root: clone, ask: () => fork });
            expect(result.status).toBe(1);
            expect(result.stdout).toBe('');
            expect(result.stderr).toContain('#42 (theirs): from a fork');
            expect(result.stderr).toContain(
                '#43 (never-fetched): origin/never-fetched not fetched',
            );
        }
    });

    it('SPECID-06: a bad area or command is a usage error before GitHub is asked', () => {
        const clone = repo();
        const never = () => {
            throw new Error('asked');
        };
        expect(run(['free', 'lower'], { root: clone, ask: never }).status).toBe(2);
        expect(run(['nope'], { root: clone, ask: never }).status).toBe(2);
    });
});
