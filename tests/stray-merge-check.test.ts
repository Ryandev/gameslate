import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { guardNotNull } from '@mabelguide/sdk';
import { describe as refusal, strayMerges } from '../tools/stray-merge-check.mjs';

/* a pre-commit hook sets GIT_*, which would point these calls at the outer repo */
const outsideGit = {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
};

const TOOL = path.join(import.meta.dirname, '..', 'tools', 'stray-merge-check.mjs');
const LINES = Array.from({ length: 30 }, (_, i) => `line ${i}`);
const at = (n: number, text: string) => LINES.map((l, i) => (i === n ? text : l)).join('\n');

interface Repo {
    dir: string;
    git: (...args: string[]) => string;
    /** Commit these files on the current branch (a null deletes). */
    commit: (files: Record<string, string>) => string;
    /** Merge `main` into the current branch, leaving it uncommitted (a conflict is not an error). */
    mergeMain: () => void;
    /** Commit what the merge in progress holds, after these edits. */
    finish: (files?: Record<string, string>) => string;
    /** The tool's answer for the branch `pr` against `main`. */
    check: () => { merge: string; files: string[] }[];
}

/** A repo with `main` holding three files, and a branch `pr` that left it. */
function withRepo(body: (repo: Repo) => void): void {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stray-merge-'));
    const git = (...args: string[]) =>
        execFileSync('git', ['-C', dir, ...args], {
            env: outsideGit,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        });
    const write = (files: Record<string, string>) => {
        for (const [file, text] of Object.entries(files))
            fs.writeFileSync(path.join(dir, file), text);
    };
    const commit = (files: Record<string, string>) => {
        write(files);
        git('add', '--all');
        git('commit', '-qm', 'change');
        return git('rev-parse', 'HEAD').trim();
    };
    try {
        git('init', '-q', '-b', 'main');
        /* never run the next calls in whatever repo the temp dir may sit inside */
        expect(fs.realpathSync(git('rev-parse', '--show-toplevel').trim())).toBe(
            fs.realpathSync(dir),
        );
        commit({ 'shared.txt': LINES.join('\n'), 'mine.txt': 'base\n', 'theirs.txt': 'base\n' });
        git('checkout', '-qb', 'pr');
        body({
            dir,
            git,
            commit,
            mergeMain: () => {
                try {
                    git('merge', '--no-ff', '--no-commit', 'main');
                } catch {
                    /* a conflict leaves the merge in progress, which is what the test settles */
                }
            },
            finish: files => {
                write(files ?? {});
                git('add', '--all');
                git('commit', '-qm', 'merge main');
                return git('rev-parse', 'HEAD').trim();
            },
            check: () => strayMerges(git, 'main', 'pr'),
        });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/** `main` moves on: it changes `theirs.txt` (and the shared file's line 5 when asked). */
function mainMoves(r: Repo, files: Record<string, string> = { 'theirs.txt': 'main moved\n' }) {
    r.git('checkout', '-q', 'main');
    r.commit(files);
    r.git('checkout', '-q', 'pr');
}

describe('a merge of main that changed a file by hand', () => {
    it('STRAY-01: a clean merge, as `gh pr update-branch` makes, passes', () => {
        withRepo(r => {
            r.commit({ 'mine.txt': 'the PR wrote this\n' });
            mainMoves(r);
            r.mergeMain();
            r.finish();
            expect(r.check()).toEqual([]);
        });
    });

    it('STRAY-02: a settled conflict in a file the PR also changes passes', () => {
        withRepo(r => {
            r.commit({ 'shared.txt': at(10, 'the PR wrote this') });
            mainMoves(r, { 'shared.txt': at(10, 'main wrote this') });
            r.mergeMain();
            r.finish({ 'shared.txt': at(10, 'both') });
            expect(r.check()).toEqual([]);
        });
    });

    it('STRAY-03: a merge that puts back a main file the PR never touched fails, naming it', () => {
        withRepo(r => {
            r.commit({ 'mine.txt': 'the PR wrote this\n' });
            mainMoves(r, { 'theirs.txt': 'main moved\n', 'new.txt': 'main added\n' });
            r.mergeMain();
            const merge = r.finish({ 'theirs.txt': 'base\n', 'new.txt': 'main added, then not\n' });
            expect(r.check()).toEqual([{ merge, files: ['new.txt', 'theirs.txt'] }]);
            const text = refusal(r.check());
            expect(text).toContain(merge);
            expect(text).toContain('theirs.txt');
            /* the fix, STRAY-06 */
            expect(text).toContain('first parent');
        });
    });

    it('STRAY-03: the same fault from a merge made with `-s ours`, which drops all of main', () => {
        withRepo(r => {
            r.commit({ 'mine.txt': 'the PR wrote this\n' });
            mainMoves(r);
            r.git('merge', '--no-ff', '-s', 'ours', '-m', 'merge main', 'main');
            expect(r.check().flatMap(m => m.files)).toEqual(['theirs.txt']);
        });
    });

    it('STRAY-04: a branch with no merge commit passes', () => {
        withRepo(r => {
            r.commit({ 'mine.txt': 'the PR wrote this\n' });
            r.commit({ 'theirs.txt': 'the PR wrote this too\n' });
            expect(r.check()).toEqual([]);
        });
    });

    it('STRAY-04: with two merges only the one that holds a file by hand is named', () => {
        withRepo(r => {
            r.commit({ 'mine.txt': 'the PR wrote this\n' });
            mainMoves(r);
            r.mergeMain();
            r.finish();
            mainMoves(r, { 'theirs.txt': 'main moved again\n' });
            r.mergeMain();
            const bad = r.finish({ 'theirs.txt': 'main moved\n' });
            expect(r.check()).toEqual([{ merge: bad, files: ['theirs.txt'] }]);
        });
    });

    it('STRAY-05: a hand change in a file the PR also changes, but git did not conflict, fails', () => {
        withRepo(r => {
            r.commit({ 'mine.txt': 'the PR wrote this\n' });
            mainMoves(r);
            r.mergeMain();
            const merge = r.finish({ 'mine.txt': 'changed again inside the merge\n' });
            expect(r.check()).toEqual([{ merge, files: ['mine.txt'] }]);
        });
    });

    it('STRAY-06: a shallow history is refused, not passed', () => {
        withRepo(r => {
            r.commit({ 'mine.txt': 'the PR wrote this\n' });
            const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'stray-merge-shallow-'));
            try {
                execFileSync(
                    'git',
                    ['clone', '-q', '--depth', '1', '--branch', 'pr', `file://${r.dir}`, clone],
                    { env: outsideGit },
                );
                const git = (...args: string[]) =>
                    execFileSync('git', ['-C', clone, ...args], {
                        env: outsideGit,
                        encoding: 'utf8',
                    });
                expect(() => strayMerges(git, 'origin/main', 'HEAD')).toThrow(/shallow/);
            } finally {
                fs.rmSync(clone, { recursive: true, force: true });
            }
        });
    });

    it('STRAY-06: a merge of three parents is refused', () => {
        withRepo(r => {
            r.git('checkout', '-q', 'main');
            r.git('checkout', '-qb', 'a');
            r.commit({ 'theirs.txt': 'a\n' });
            r.git('checkout', '-q', 'main');
            r.git('checkout', '-qb', 'b');
            r.commit({ 'mine.txt': 'b\n' });
            r.git('checkout', '-q', 'pr');
            r.git('merge', '-q', '--no-ff', '-m', 'octopus', 'a', 'b');
            expect(() => r.check()).toThrow(/two parents/);
        });
    });

    it('STRAY-07: the command exits 1 listing the file, 0 when clean, 2 without arguments', () => {
        withRepo(r => {
            r.commit({ 'mine.txt': 'the PR wrote this\n' });
            const run = (...args: string[]) => {
                try {
                    const stdout = execFileSync('node', [TOOL, ...args], {
                        env: outsideGit,
                        encoding: 'utf8',
                        stdio: ['ignore', 'pipe', 'pipe'],
                    });
                    return { status: 0, stdout, stderr: '' };
                } catch (error) {
                    const e = error as { status: number; stdout: string; stderr: string };
                    return { status: e.status, stdout: e.stdout, stderr: e.stderr };
                }
            };
            expect(run('main', 'pr', r.dir).status).toBe(0);
            expect(run().status).toBe(2);
            mainMoves(r);
            r.mergeMain();
            r.finish({ 'theirs.txt': 'base\n' });
            const bad = run('main', 'pr', r.dir);
            expect(bad.status).toBe(1);
            expect(bad.stderr).toContain('theirs.txt');
        });
    });
});

describe('where the check runs', () => {
    const workflow = fs.readFileSync(
        path.join(import.meta.dirname, '..', '.github', 'workflows', 'stray-merge.yml'),
        'utf8',
    );

    it('STRAY-08: a workflow runs it on pull requests only, on their own head and all the history', () => {
        expect(workflow).toMatch(/^on:\n {2}pull_request:/m);
        expect(workflow).not.toMatch(/^ {2}(push|schedule|workflow_dispatch):/m);
        expect(workflow).toContain('ref: ${{ github.event.pull_request.head.sha }}');
        expect(workflow).toContain('fetch-depth: 0');
        expect(workflow).toMatch(/^permissions:\n {2}contents: read$/m);
        expect(workflow).not.toMatch(/write/);
    });

    /** The workflow's own last step, run in `r` as Actions would run it. */
    const runStep = (r: Repo) => {
        const script = workflow.split(/^ {8}run: \|\n/m)[1];
        guardNotNull(script, 'the workflow has no run block');
        const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'stray-merge-step-'));
        try {
            return spawnSync('bash', ['-e', '-c', script], {
                cwd: r.dir,
                env: {
                    ...outsideGit,
                    PATH: `${path.dirname(process.execPath)}:${process.env.PATH ?? ''}`,
                    RUNNER_TEMP: temp,
                    HEAD_SHA: r.git('rev-parse', 'pr').trim(),
                },
                encoding: 'utf8',
            });
        } finally {
            fs.rmSync(temp, { recursive: true, force: true });
        }
    };
    /** `main` gains the command after the branch `pr` left it. */
    const landTool = (r: Repo) => {
        r.git('checkout', '-q', 'main');
        fs.mkdirSync(path.join(r.dir, 'tools'));
        r.commit({
            'tools/stray-merge-check.mjs': fs.readFileSync(TOOL, 'utf8'),
            'theirs.txt': 'newer\n',
        });
        r.git('update-ref', 'refs/remotes/origin/main', 'main');
        r.git('checkout', '-q', 'pr');
    };

    it('STRAY-08: a branch from before the command is judged, not failed for lacking it', () => {
        withRepo(r => {
            r.commit({ 'mine.txt': 'mine\n' });
            landTool(r);
            expect(fs.existsSync(path.join(r.dir, 'tools'))).toBe(false);
            const done = runStep(r);
            expect(done.stderr).toBe('');
            expect(done.status).toBe(0);
        });
    });

    it("STRAY-08: a branch's own changed copy of the command doesn't answer for it", () => {
        withRepo(r => {
            r.commit({ 'mine.txt': 'mine\n' });
            landTool(r);
            r.mergeMain();
            r.finish({
                'theirs.txt': 'base\n',
                'tools/stray-merge-check.mjs': 'process.exit(0);\n',
            });
            const done = runStep(r);
            expect(done.status).toBe(1);
            expect(done.stderr).toContain('theirs.txt');
        });
    });
});
