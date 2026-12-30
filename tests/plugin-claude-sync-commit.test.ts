import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseArgs } from '../tools/check-and-commit.mjs';
import {
    checkAndCommitArgv,
    commitMessage,
    pushArgv,
    skippedRepos,
    statusEntries,
    syncRepoReported,
    syncRepo,
    valuesOf,
} from '../tools/plugin-claude-sync.mjs';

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
        git(repo, 'remote', 'set-head', 'origin', 'main');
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
        const { templateDir, origin, repo } = fixture('mabelguide-a');
        write(repo, 'unrelated.txt', "someone else's untracked work");
        const { lines } = run(repo, templateDir, {
            message: 'sync\n\nCo-Authored-By: x',
            committer,
        });
        const head = git(repo, 'rev-parse', '--short', 'HEAD');
        expect(lines.at(-1)).toBe(`mabelguide-a: pushed ${head}`);
        expect(committed).toEqual([
            ['.claude/rules/r.md', `.claude/${SPACE}`, `.claude/${NEWLINE}`],
        ]);
        expect(git(origin, 'rev-parse', '--short', 'main')).toBe(head);
        expect(git(repo, 'log', '-1', '--format=%B')).toContain('Co-Authored-By: x');
        expect(fs.readFileSync(path.join(repo, `.claude/${NEWLINE}`), 'utf8')).toBe('new2');
        expect(git(repo, 'status', '--porcelain')).toBe('?? unrelated.txt');
    });

    it('PCSYNC-01: rebases onto what another clone pushed first', () => {
        const { root, templateDir, origin, repo } = fixture('mabelguide-a');
        const other = path.join(root, 'other');
        git(root, 'clone', '-q', origin, other);
        write(other, 'elsewhere.txt', 'x');
        git(other, 'add', '.');
        git(other, 'commit', '-q', '-m', 'other');
        git(other, 'push', '-q');
        const { lines } = run(repo, templateDir, { message: 'sync', committer });
        expect(lines.at(-1)).toMatch(/^mabelguide-a: pushed [0-9a-f]+$/);
        expect(git(origin, 'log', '--format=%s', 'main')).toBe('sync\nother\nstart');
    });

    it("PCSYNC-02: skips a repo whose synced paths carry someone else's uncommitted edits", () => {
        const { templateDir, origin, repo } = fixture('mabelguide-a');
        const before = git(origin, 'rev-parse', 'main');
        /* the tracked file is gone from the tree: the template would rewrite it over a change
         * that isn't ours */
        fs.rmSync(path.join(repo, `.claude/${SPACE}`));
        const { lines } = run(repo, templateDir, { message: 'sync', committer });
        expect(lines.at(-1)).toBe(`mabelguide-a: skipped: uncommitted edits in .claude/${SPACE}`);
        expect(committed).toEqual([]);
        expect(fs.existsSync(path.join(repo, `.claude/${SPACE}`))).toBe(false);
        expect(fs.existsSync(path.join(repo, '.claude/rules/r.md'))).toBe(false);
        expect(git(origin, 'rev-parse', 'main')).toBe(before);
    });

    it('PCSYNC-03: a failing check is reported with its log, and nothing is pushed', () => {
        const { templateDir, origin, repo } = fixture('mabelguide-a');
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
        expect(line).toMatch(/^mabelguide-a: failed: \/.+\.log \(unpushed: [0-9a-f]+\)$/);
        expect(fs.readFileSync(/failed: (\S+\.log)/.exec(line)?.[1] ?? '', 'utf8')).toContain(
            'lint failed',
        );
        expect(git(origin, 'rev-parse', 'main')).toBe(before);
    });

    it('PCSYNC-03: a repo already in step gets no commit line', () => {
        const { templateDir, repo } = fixture('mabelguide-a');
        run(repo, templateDir, undefined);
        git(repo, 'add', '.');
        git(repo, 'commit', '-q', '-m', 'in step');
        git(repo, 'push', '-q');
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

    const realGit = (repo: string, args: string[], stdio?: unknown) =>
        spawnSync('git', args, { cwd: repo, encoding: 'utf8', stdio: stdio as never });

    it('PCSYNC-05: pushes to origin HEAD:<branch>, never a force', () => {
        const { templateDir, origin, repo } = fixture('mabelguide-a');
        const calls: string[][] = [];
        const spy = (r: string, args: string[], stdio?: unknown) => {
            calls.push(args);
            return realGit(r, args, stdio);
        };
        const { lines } = run(repo, templateDir, { message: 'sync', committer, git: spy });
        expect(lines.at(-1)).toMatch(/pushed/);
        expect(calls.filter(a => a[0] === 'push')).toEqual([['push', 'origin', 'HEAD:main']]);
        expect(pushArgv('main')).toEqual(['push', 'origin', 'HEAD:main']);
        expect(
            calls.flat().filter(a => /^(--force|-f|--force-with-lease|--mirror)/.test(a)),
        ).toEqual([]);
        expect(git(origin, 'rev-parse', 'main')).toBe(git(repo, 'rev-parse', 'HEAD'));
    });

    it('PCSYNC-05: refuses, writing nothing, off the default branch or with a foreign upstream', () => {
        const { templateDir, origin, repo } = fixture('mabelguide-a');
        const before = git(origin, 'rev-parse', 'main');
        git(repo, 'switch', '-q', '-c', 'topic');
        let { lines } = run(repo, templateDir, { message: 'sync', committer });
        expect(lines.at(-1)).toBe('mabelguide-a: skipped: on topic, not the default branch main');
        git(repo, 'switch', '-q', 'main');
        git(repo, 'branch', '-q', '--set-upstream-to=origin/main', 'main');
        git(repo, 'remote', 'add', 'fork', origin);
        git(repo, 'fetch', '-q', 'fork');
        git(repo, 'branch', '-q', '--set-upstream-to=fork/main', 'main');
        ({ lines } = run(repo, templateDir, { message: 'sync', committer }));
        expect(lines.at(-1)).toBe('mabelguide-a: skipped: upstream is fork/main, not origin/main');
        expect(committed).toEqual([]);
        expect(fs.existsSync(path.join(repo, '.claude/rules/r.md'))).toBe(false);
        expect(git(origin, 'rev-parse', 'main')).toBe(before);
    });

    it("PCSYNC-05: refuses when another commit is unpushed, so a push can't carry it", () => {
        const { templateDir, origin, repo } = fixture('mabelguide-a');
        const before = git(origin, 'rev-parse', 'main');
        write(repo, 'other.txt', "another agent's work");
        git(repo, 'add', 'other.txt');
        git(repo, 'commit', '-q', '-m', 'unpushed');
        const sha = git(repo, 'rev-parse', '--short', 'HEAD');
        const { lines, stale } = run(repo, templateDir, { message: 'sync', committer });
        expect(lines.at(-1)).toContain(`skipped: unpushed commits (${sha})`);
        expect(stale).toBeGreaterThan(0);
        expect(committed).toEqual([]);
        expect(fs.existsSync(path.join(repo, '.claude/rules/r.md'))).toBe(false);
        expect(git(origin, 'rev-parse', 'main')).toBe(before);
    });

    it('PCSYNC-06: skips, writing nothing, for a tracked edit outside the synced paths', () => {
        const { templateDir, repo } = fixture('mabelguide-a');
        write(repo, 'plugin/manifest.json', '{"edited":true}');
        const { lines, stale } = run(repo, templateDir, { message: 'sync', committer });
        expect(lines.at(-1)).toBe(
            'mabelguide-a: skipped: uncommitted edits in plugin/manifest.json',
        );
        expect(stale).toBeGreaterThan(0);
        expect(committed).toEqual([]);
        expect(fs.existsSync(path.join(repo, '.claude/rules/r.md'))).toBe(false);
        expect(fs.readFileSync(path.join(repo, 'plugin/manifest.json'), 'utf8')).toBe(
            '{"edited":true}',
        );
    });

    it('PCSYNC-06: a conflicting rebase is aborted, the unpushed commit is named, a rerun sees it', () => {
        const { root, templateDir, origin, repo } = fixture('mabelguide-a');
        const other = path.join(root, 'other');
        git(root, 'clone', '-q', origin, other);
        write(other, '.claude/rules/r.md', 'someone else wrote this first');
        git(other, 'add', '.');
        git(other, 'commit', '-q', '-m', 'other');
        git(other, 'push', '-q');
        const before = git(origin, 'rev-parse', 'main');
        const { lines, stale } = run(repo, templateDir, { message: 'sync', committer });
        const sha = git(repo, 'rev-parse', '--short', 'HEAD');
        expect(lines.at(-1)).toMatch(
            new RegExp(`^mabelguide-a: failed: .+\\.log \\(unpushed: ${sha}\\)$`),
        );
        expect(stale).toBeGreaterThan(0);
        expect(fs.existsSync(path.join(repo, '.git/rebase-merge'))).toBe(false);
        expect(fs.existsSync(path.join(repo, '.git/rebase-apply'))).toBe(false);
        expect(git(origin, 'rev-parse', 'main')).toBe(before);
        /* the files now match the template, which is what used to read as "in step" */
        const again = run(repo, templateDir, { message: 'sync', committer });
        expect(again.lines.at(-1)).toContain(
            `failed: unpushed commits (${sha}) from an earlier run`,
        );
        expect(again.stale).toBeGreaterThan(0);
    });

    it('PCSYNC-06: a failed check names the uncommitted files, and a rerun sees them', () => {
        const { templateDir, repo } = fixture('mabelguide-a');
        const failing = () => 1;
        const { lines, stale } = run(repo, templateDir, { message: 'sync', committer: failing });
        expect(lines.at(-1)).toMatch(
            /^mabelguide-a: failed: .+\.log \(uncommitted: [\s\S]*r\.md[\s\S]*\)$/,
        );
        expect(stale).toBeGreaterThan(0);
        const again = run(repo, templateDir, { message: 'sync', committer });
        expect(again.lines.at(-1)).toContain('failed: uncommitted synced files');
        expect(again.lines.at(-1)).toContain('.claude/rules/r.md');
        expect(again.stale).toBeGreaterThan(0);
    });

    it('PCSYNC-06: a staged rename lists both paths, a newline path stays whole', () => {
        const { repo } = fixture('mabelguide-a');
        git(repo, 'mv', 'plugin/manifest.json', 'plugin/m.json');
        write(repo, 'x\ny.txt', 'u');
        const entries = statusEntries(repo);
        expect(entries.map(e => e.path).sort()).toEqual([
            'plugin/m.json',
            'plugin/manifest.json',
            'x\ny.txt',
        ]);
        expect(entries.find(e => e.path === 'x\ny.txt')?.tracked).toBe(false);
    });

    it('PCSYNC-01: check-and-commit itself refuses a path holding a newline', () => {
        expect(parseArgs(['-m', 'msg', '.claude/x\ny.md'])).toMatch(/holds a newline/);
        expect(parseArgs(['-m', 'msg', '.claude/a b.md'])).toEqual({
            message: 'msg',
            paths: ['.claude/a b.md'],
            remote: false,
        });
    });

    it('PCSYNC-07: a flag with no value, or another flag as its value, is an error naming it', () => {
        expect(valuesOf(['--trailer', 'T: 1', '--trailer', 'T: 2'], '--trailer')).toEqual([
            'T: 1',
            'T: 2',
        ]);
        for (const argv of [['--trailer'], ['--skip', '--write'], ['--commit', '--write']]) {
            expect(() => valuesOf(argv, argv[0] ?? '')).toThrow(`${argv[0]} needs a value`);
        }
        const tool = path.resolve(import.meta.dirname, '../tools/plugin-claude-sync.mjs');
        for (const args of [
            ['--write', '--commit', 'm', '--trailer'],
            ['--write', '--commit', 'm', '--skip', '--write'],
            ['--write', '--commit', '--write'],
        ]) {
            const r = spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8' });
            expect(r.status).toBe(2);
        }
    });

    it('PCSYNC-07: --skip names the repos left out', () => {
        expect([
            ...skippedRepos(['--write', '--skip', 'mabelguide-a', '--skip', 'mabelguide-b']),
        ]).toEqual(['mabelguide-a', 'mabelguide-b']);
        expect(skippedRepos(['--write']).size).toBe(0);
    });

    it('PCSYNC-07: a repo whose git call throws is reported failed, not thrown', () => {
        const { root, templateDir } = fixture('mabelguide-a');
        const notRepo = path.join(root, 'mabelguide-b');
        fs.mkdirSync(notRepo);
        const result = syncRepoReported({
            repo: notRepo,
            templateDir,
            parts,
            earlierOf,
            write: true,
            commit: { message: 'sync', committer },
        });
        expect(result.lines[0]).toMatch(/^mabelguide-b: failed: git status failed/);
        expect(result.stale).toBe(1);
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
