import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkAndCommitArgv, commitMessage, syncRepo } from '../tools/plugin-claude-sync.mjs';

const write = (dir: string, file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
};

const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, env: process.env, encoding: 'utf8' }).trim();

/* `plugins:claude --write --commit` (PCSYNC): temporary repos with a bare origin each. A
 * pre-commit hook sets GIT_* naming the outer repo, which the temporary repos' git calls (and the
 * tool's own, which read process.env) must not see (secret-check.test.ts). */
describe('plugin-claude-sync --commit', () => {
    const saved = { ...process.env };
    const dropGit = () => {
        for (const k of Object.keys(process.env)) if (k.startsWith('GIT_')) delete process.env[k];
    };
    beforeEach(() => {
        dropGit();
        Object.assign(process.env, {
            GIT_AUTHOR_NAME: 't',
            GIT_AUTHOR_EMAIL: 't@example.com',
            GIT_COMMITTER_NAME: 't',
            GIT_COMMITTER_EMAIL: 't@example.com',
        });
    });
    afterEach(() => {
        dropGit();
        Object.assign(process.env, saved);
    });

    const parts = [{ from: 'claude', to: '.claude', files: undefined, targetOf: (f: string) => f }];
    const SPACE = 'skills/a b/SKILL.md';
    const NEWLINE = 'skills/line\nbreak.md';

    /* a template of three files and a plugin repo cloned from a bare origin, one commit in */
    function fixture(name: string) {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-commit-'));
        const templateDir = path.join(root, 'template');
        write(templateDir, `claude/${SPACE}`, 'new1');
        write(templateDir, `claude/${NEWLINE}`, 'new2');
        write(templateDir, 'claude/rules/r.md', 'new3');
        const origin = path.join(root, 'origin.git');
        fs.mkdirSync(origin);
        git(origin, 'init', '-q', '--bare', '-b', 'main');
        const repo = path.join(root, name);
        git(root, 'clone', '-q', origin, repo);
        write(repo, 'plugin/manifest.json', '{}');
        write(repo, `.claude/${SPACE}`, 'old1');
        git(repo, 'add', '.');
        git(repo, 'commit', '-q', '-m', 'start');
        git(repo, 'push', '-q', '-u', 'origin', 'HEAD:main');
        return { root, templateDir, origin, repo };
    }

    const earlierOf = (file: string) => (file.endsWith('a b/SKILL.md') ? ['old1'] : []);
    const committed: string[][] = [];
    beforeEach(() => {
        committed.length = 0;
    });
    /* stands for check-and-commit: commits the named paths, as the real one does after its check */
    const committer = (repo: string, paths: string[], message: string) => {
        committed.push(paths);
        git(repo, 'add', '--', ...paths);
        git(repo, 'commit', '-q', '-m', message, '--', ...paths);
        return 0;
    };
    const run = (
        repo: string,
        templateDir: string,
        commit: Parameters<typeof syncRepo>[0]['commit'],
    ) => syncRepo({ repo, templateDir, parts, earlierOf, write: true, commit });

    it('PCSYNC-01: commits exactly the synced paths, whole, then pushes', () => {
        const { templateDir, origin, repo } = fixture('gameslate-a');
        write(repo, 'unrelated.txt', "someone else's untracked work");
        const { lines } = run(repo, templateDir, {
            message: 'sync\n\nCo-Authored-By: x',
            committer,
        });
        const head = git(repo, 'rev-parse', '--short', 'HEAD');
        expect(lines.at(-1)).toBe(`gameslate-a: pushed ${head}`);
        expect(committed).toEqual([
            ['.claude/rules/r.md', `.claude/${SPACE}`, `.claude/${NEWLINE}`],
        ]);
        expect(git(origin, 'rev-parse', '--short', 'main')).toBe(head);
        expect(git(repo, 'log', '-1', '--format=%B')).toContain('Co-Authored-By: x');
        expect(fs.readFileSync(path.join(repo, `.claude/${NEWLINE}`), 'utf8')).toBe('new2');
        expect(git(repo, 'status', '--porcelain')).toBe('?? unrelated.txt');
    });

    it('PCSYNC-01: rebases onto what another clone pushed first', () => {
        const { root, templateDir, origin, repo } = fixture('gameslate-a');
        const other = path.join(root, 'other');
        git(root, 'clone', '-q', origin, other);
        write(other, 'elsewhere.txt', 'x');
        git(other, 'add', '.');
        git(other, 'commit', '-q', '-m', 'other');
        git(other, 'push', '-q');
        const { lines } = run(repo, templateDir, { message: 'sync', committer });
        expect(lines.at(-1)).toMatch(/^gameslate-a: pushed [0-9a-f]+$/);
        expect(git(origin, 'log', '--format=%s', 'main')).toBe('sync\nother\nstart');
    });

    it("PCSYNC-02: skips a repo whose synced paths carry someone else's uncommitted edits", () => {
        const { templateDir, origin, repo } = fixture('gameslate-a');
        const before = git(origin, 'rev-parse', 'main');
        /* the tracked file is gone from the tree: the template would rewrite it over a change
         * that isn't ours */
        fs.rmSync(path.join(repo, `.claude/${SPACE}`));
        const { lines } = run(repo, templateDir, { message: 'sync', committer });
        expect(lines.at(-1)).toBe(`gameslate-a: skipped: uncommitted edits in .claude/${SPACE}`);
        expect(committed).toEqual([]);
        expect(fs.existsSync(path.join(repo, `.claude/${SPACE}`))).toBe(false);
        expect(fs.existsSync(path.join(repo, '.claude/rules/r.md'))).toBe(false);
        expect(git(origin, 'rev-parse', 'main')).toBe(before);
    });

    it('PCSYNC-03: a failing check is reported with its log, and nothing is pushed', () => {
        const { templateDir, origin, repo } = fixture('gameslate-a');
        const before = git(origin, 'rev-parse', 'main');
        /* a commit is there to push, as when a hook fails after the commit: the exit status alone
         * must hold the push back */
        const failing = (repo: string, paths: string[], message: string, fd: number) => {
            committer(repo, paths, message);
            fs.writeSync(fd, 'lint failed: nope\n');
            return 1;
        };
        const { lines } = run(repo, templateDir, { message: 'sync', committer: failing });
        const line = lines.at(-1) ?? '';
        expect(line).toMatch(/^gameslate-a: failed: \/.+\.log$/);
        expect(fs.readFileSync(line.replace(/^.*failed: /, ''), 'utf8')).toContain('lint failed');
        expect(git(origin, 'rev-parse', 'main')).toBe(before);
    });

    it('PCSYNC-03: a repo already in step gets no commit line', () => {
        const { templateDir, repo } = fixture('gameslate-a');
        run(repo, templateDir, undefined);
        git(repo, 'add', '.');
        git(repo, 'commit', '-q', '-m', 'in step');
        const { lines } = run(repo, templateDir, { message: 'sync', committer });
        expect(lines).toEqual([]);
        expect(committed).toEqual([]);
    });

    it('PCSYNC-01: gives the repo check-and-commit an argv array, the message whole', () => {
        const paths = ['.claude/a b/c.md', '.claude/x\ny.md'];
        const message = commitMessage('sync agent files', ['Co-Authored-By: A <a@b>', 'T: 2']);
        expect(message).toBe('sync agent files\n\nCo-Authored-By: A <a@b>\nT: 2');
        expect(commitMessage('m', [])).toBe('m');
        expect(checkAndCommitArgv(message, paths)).toEqual([
            'tools/check-and-commit.mjs',
            '-m',
            message,
            ...paths,
        ]);
    });

    it('PCSYNC-04: --commit without --write, or without a message, exits 2', () => {
        const tool = path.resolve(import.meta.dirname, '../tools/plugin-claude-sync.mjs');
        for (const args of [
            ['--commit', 'm'],
            ['--write', '--commit'],
        ]) {
            const r = spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8' });
            expect([r.status, r.stderr]).toEqual([2, '--commit "<message>" goes with --write\n']);
        }
    });
});
