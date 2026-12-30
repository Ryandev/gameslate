import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { identityProblem } from '../tools/check-and-commit.mjs';
import {
    checkMergedForkRange,
    checkMessageTrailers,
    checkForkRange,
    githubPullsLookup,
    isMergedForkPull,
    checkPendingIdentity,
    checkRange,
    commitProblems,
    DEPENDABOT_AUTHOR,
    describeProblem,
    parseMailmap,
    readDeclared,
} from '../tools/identity-check.mjs';

/*
 * The identity check (`tools/identity-check.mjs`, IDENT-01 to IDENT-09, #224). The same file is
 * the plugin template's `plugin/identity-check.test.ts`. Addresses here are made up.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TOOL = path.join(ROOT, 'tools/identity-check.mjs');

/* the tests' own repositories: none of the GIT_* a pre-commit hook sets (testing.md, Policy scans) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);
const spawnOutside = (cmd: string, args: readonly string[], options: object) =>
    spawnSync(cmd, args, { ...options, env: outsideGit });

const MAILMAP = [
    '# declared',
    'Pat Maintainer <pat@users.noreply.example.com>',
    'Claude <noreply@anthropic.com>',
    'Pat Maintainer <pat@users.noreply.example.com> <old-private@example.com>',
    '',
].join('\n');

const made: string[] = [];
afterEach(() => {
    for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

type Who = { name: string; email: string };
const PAT: Who = { name: 'Pat Maintainer', email: 'pat@users.noreply.example.com' };

function scratchRepo() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-identity-'));
    made.push(dir);
    const git = (args: string[], env: Record<string, string> = {}) =>
        execFileSync('git', args, {
            cwd: dir,
            encoding: 'utf8',
            env: { ...outsideGit, ...env },
        }).trim();
    git(['init', '-q', '-b', 'main']);
    fs.writeFileSync(path.join(dir, '.mailmap'), MAILMAP);
    const commit = (author: Who, committer: Who = author, message = 'a change') =>
        git(['commit', '--allow-empty', '-q', '-m', message], {
            GIT_AUTHOR_NAME: author.name,
            GIT_AUTHOR_EMAIL: author.email,
            GIT_COMMITTER_NAME: committer.name,
            GIT_COMMITTER_EMAIL: committer.email,
        });
    return { dir, git, commit };
}

const check = (dir: string, range: string) =>
    checkRange(range, readDeclared(dir), spawnOutside, dir);

describe('the identity check', () => {
    it('IDENT-01: refuses a commit whose author or committer email is undeclared', () => {
        const { dir, commit } = scratchRepo();
        commit({ name: 'Pat Maintainer', email: 'pat@private.example.com' }, PAT);
        commit(PAT, { name: 'Pat Maintainer', email: 'pat@private.example.com' });
        const result = check(dir, 'HEAD');
        expect(result.kind).toBe('checked');
        if (result.kind !== 'checked') return;
        expect(result.problems.map(p => [p.role, p.parts])).toEqual([
            ['committer', ['email']],
            ['author', ['email']],
        ]);
    });

    it('IDENT-01: an address a .mailmap line maps from is not declared', () => {
        expect(parseMailmap(MAILMAP).map(d => d.email)).toEqual([
            'pat@users.noreply.example.com',
            'noreply@anthropic.com',
            'pat@users.noreply.example.com',
        ]);
    });

    it('IDENT-02: refuses an undeclared name, even at a declared email', () => {
        const { dir, commit } = scratchRepo();
        commit({ name: 'Claude (thinkpad)', email: 'noreply@anthropic.com' });
        const result = check(dir, 'HEAD');
        if (result.kind !== 'checked') throw new Error('expected a checked result');
        expect(result.problems.map(p => [p.role, p.parts])).toEqual([
            ['author', ['name']],
            ['committer', ['name']],
        ]);
    });

    it('IDENT-02: refuses a declared name at another declared identity’s email', () => {
        const declared = parseMailmap(MAILMAP);
        const mixed = { name: 'Pat Maintainer', email: 'noreply@anthropic.com' };
        expect(commitProblems({ author: mixed, committer: PAT, trailers: [] }, declared)).toEqual([
            { role: 'author', parts: ['name and email together'] },
        ]);
    });

    it.each([
        ['a declared identity', PAT],
        ['Claude', { name: 'Claude', email: 'noreply@anthropic.com' }],
        ['Claude with a model', { name: 'Claude Sonnet 5.5', email: 'noreply@anthropic.com' }],
        ['Claude with another model', { name: 'Claude Opus 4', email: 'noreply@anthropic.com' }],
    ])('IDENT-03: passes %s', (_label, who) => {
        const { dir, commit } = scratchRepo();
        commit(who);
        expect(check(dir, 'HEAD')).toEqual({ kind: 'checked', problems: [] });
    });

    it.each([
        ['a machine name', 'Claude (thinkpad)'],
        ['a stray word', 'Claude Sonnet 5.5 extra words'],
        ['a lower-case name', 'claude'],
    ])('IDENT-03: Claude’s pattern refuses %s', (_label, name) => {
        const declared = parseMailmap(MAILMAP);
        const claude = { name, email: 'noreply@anthropic.com' };
        expect(
            commitProblems({ author: claude, committer: claude, trailers: [] }, declared),
        ).toHaveLength(2);
    });

    it('IDENT-03: Claude’s pattern applies only while .mailmap declares Claude’s address', () => {
        const declared = parseMailmap('Pat Maintainer <pat@users.noreply.example.com>\n');
        const claude = { name: 'Claude Sonnet 5.5', email: 'noreply@anthropic.com' };
        expect(
            commitProblems({ author: claude, committer: PAT, trailers: [] }, declared),
        ).toHaveLength(1);
    });

    it('IDENT-04: GitHub is a committer on a commit with a declared author, and only then', () => {
        const { dir, commit } = scratchRepo();
        const github = { name: 'GitHub', email: 'noreply@github.com' };
        commit(PAT, github);
        expect(check(dir, 'HEAD')).toEqual({ kind: 'checked', problems: [] });

        /* the account's primary email as the author, GitHub's usual merge commit */
        commit({ name: 'Pat Maintainer', email: 'pat@private.example.com' }, github);
        const result = check(dir, 'HEAD~1..HEAD');
        if (result.kind !== 'checked') throw new Error('expected a checked result');
        expect(result.problems.map(p => [p.role, p.parts])).toEqual([['author', ['email']]]);

        /* GitHub as an author is not declared */
        commit(github, github);
        const asAuthor = check(dir, 'HEAD~1..HEAD');
        if (asAuthor.kind !== 'checked') throw new Error('expected a checked result');
        expect(asAuthor.problems.map(p => p.role)).toEqual(['author']);
    });

    it('IDENT-11: a merge commit GitHub makes, with the declared noreply author, passes', () => {
        const { dir, git, commit } = scratchRepo();
        const github = { name: 'GitHub', email: 'noreply@github.com' };
        commit(PAT);
        git(['checkout', '-q', '-b', 'feature']);
        commit(PAT, PAT, 'on the branch');
        git(['checkout', '-q', 'main']);
        commit(PAT, PAT, 'on main');
        /* what GitHub's merge button records: the account's author, GitHub as committer */
        git(['merge', '--no-ff', '-q', '-m', 'Merge pull request #1 from x/feature', 'feature'], {
            GIT_AUTHOR_NAME: PAT.name,
            GIT_AUTHOR_EMAIL: PAT.email,
            GIT_COMMITTER_NAME: github.name,
            GIT_COMMITTER_EMAIL: github.email,
        });
        expect(git(['log', '-1', '--merges', '--format=%p']).split(' ')).toHaveLength(2);
        expect(check(dir, 'HEAD')).toEqual({ kind: 'checked', problems: [] });
    });

    it('IDENT-12: Dependabot is an author with GitHub as committer, and only that', () => {
        const { dir, commit } = scratchRepo();
        const github = { name: 'GitHub', email: 'noreply@github.com' };
        const bot = DEPENDABOT_AUTHOR;
        commit(bot, github);
        expect(check(dir, 'HEAD')).toEqual({ kind: 'checked', problems: [] });
        const refused = (author: Who, committer: Who) => {
            commit(author, committer);
            const result = check(dir, 'HEAD~1..HEAD');
            if (result.kind !== 'checked') throw new Error('expected a checked result');
            return result.problems.map(p => [p.role, p.parts]);
        };
        /* the bot as committer, or beside a person */
        expect(refused(bot, bot)).toEqual([
            ['author', ['email', 'name']],
            ['committer', ['email', 'name']],
        ]);
        expect(refused(bot, PAT)).toEqual([['author', ['email', 'name']]]);
        /* the name at another address, and another name at the bot's address */
        expect(refused({ ...bot, email: 'bot@example.com' }, github)).toEqual([
            ['author', ['email', 'name']],
        ]);
        expect(refused({ name: 'Mallory', email: bot.email }, github)).toEqual([
            ['author', ['email', 'name']],
        ]);
    });

    it('IDENT-05: checks Co-Authored-By trailers like an author', () => {
        const { dir, commit } = scratchRepo();
        commit(PAT, PAT, 'ok\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>');
        expect(check(dir, 'HEAD')).toEqual({ kind: 'checked', problems: [] });

        commit(PAT, PAT, 'bad\n\nCo-Authored-By: Claude (thinkpad) <noreply@anthropic.com>');
        commit(PAT, PAT, 'bad\n\nCo-authored-by: Someone <someone@example.com>');
        commit(PAT, PAT, 'bad\n\nCo-Authored-By: no address here');
        const result = check(dir, 'HEAD~3..HEAD');
        if (result.kind !== 'checked') throw new Error('expected a checked result');
        expect(result.problems.map(p => p.role)).toEqual([
            'Co-Authored-By trailer',
            'Co-Authored-By trailer',
            'Co-Authored-By trailer',
        ]);
    });

    it('IDENT-05: a trailer with a space before its colon is still read as one', () => {
        const { dir, commit } = scratchRepo();
        commit(PAT, PAT, 'bad\n\nCo-Authored-By : Bob <bob@example.com>');
        const result = check(dir, 'HEAD');
        if (result.kind !== 'checked') throw new Error('expected a checked result');
        expect(result.problems.map(p => p.role)).toEqual(['Co-Authored-By trailer']);
    });

    it('IDENT-06: refuses the identity about to commit when it is undeclared', () => {
        const { dir } = scratchRepo();
        const pending = (env: Record<string, string>) =>
            checkPendingIdentity(
                readDeclared(dir),
                (cmd, args, options) =>
                    spawnSync(cmd, args, { ...options, env: { ...outsideGit, ...env } }),
                dir,
            );
        const declared = {
            GIT_AUTHOR_NAME: PAT.name,
            GIT_AUTHOR_EMAIL: PAT.email,
            GIT_COMMITTER_NAME: PAT.name,
            GIT_COMMITTER_EMAIL: PAT.email,
        };
        expect(pending(declared)).toEqual({ kind: 'checked', problems: [] });
        const thinkpad = pending({
            ...declared,
            GIT_AUTHOR_NAME: 'Claude (thinkpad)',
            GIT_AUTHOR_EMAIL: 'noreply@anthropic.com',
        });
        if (thinkpad.kind !== 'checked') throw new Error('expected a checked result');
        expect(thinkpad.problems.map(p => [p.role, p.parts])).toEqual([['author', ['name']]]);
        const stray = pending({ ...declared, GIT_COMMITTER_EMAIL: 'me@laptop.example.com' });
        if (stray.kind !== 'checked') throw new Error('expected a checked result');
        expect(stray.problems.map(p => [p.role, p.parts])).toEqual([['committer', ['email']]]);
    });

    it('IDENT-06: the command exits 1 for an undeclared identity and 0 for a declared one', () => {
        const { dir } = scratchRepo();
        const run = (env: Record<string, string>) =>
            spawnSync('node', [TOOL, 'ident'], {
                cwd: dir,
                encoding: 'utf8',
                env: { ...outsideGit, ...env },
            });
        const identity = (name: string, email: string) => ({
            GIT_AUTHOR_NAME: name,
            GIT_AUTHOR_EMAIL: email,
            GIT_COMMITTER_NAME: name,
            GIT_COMMITTER_EMAIL: email,
        });
        expect(run(identity(PAT.name, PAT.email)).status).toBe(0);
        const refused = run(identity('Claude (thinkpad)', 'noreply@anthropic.com'));
        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain('Claude (thinkpad)');
    });

    it('IDENT-06: check-and-commit reads its message’s trailers before it starts', () => {
        const declared = parseMailmap(MAILMAP);
        expect(
            checkMessageTrailers(
                'x\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>',
                declared,
            ),
        ).toEqual([]);
        expect(
            checkMessageTrailers(
                'x\n\nCo-Authored-By: Claude (thinkpad) <noreply@anthropic.com>',
                declared,
            ),
        ).toHaveLength(1);
    });

    it('IDENT-06: check-and-commit’s identityProblem names the identity and trailer, or says nothing', () => {
        const { dir } = scratchRepo();
        const inRepo =
            (env: Record<string, string>) =>
            (cmd: string, args: readonly string[], options: object) =>
                spawnSync(cmd, args, { ...options, cwd: dir, env: { ...outsideGit, ...env } });
        const declared = {
            GIT_AUTHOR_NAME: PAT.name,
            GIT_AUTHOR_EMAIL: PAT.email,
            GIT_COMMITTER_NAME: PAT.name,
            GIT_COMMITTER_EMAIL: PAT.email,
        };
        const previous = process.cwd();
        process.chdir(dir);
        try {
            expect(identityProblem('fine', inRepo(declared))).toBeUndefined();
            expect(
                identityProblem(
                    'x\n\nCo-Authored-By: Claude (thinkpad) <noreply@anthropic.com>',
                    inRepo(declared),
                ),
            ).toContain('Co-Authored-By trailer');
            const wrong = identityProblem(
                'fine',
                inRepo({ ...declared, GIT_AUTHOR_EMAIL: 'me@laptop.example.com' }),
            );
            expect(wrong).toContain("the author's email isn't declared");
            expect(wrong).toContain('me@laptop.example.com');
        } finally {
            process.chdir(previous);
        }
    });

    it('IDENT-07: a range refusal names the commit and the part, never the value', () => {
        const { dir, commit } = scratchRepo();
        commit({ name: 'Pat Maintainer', email: 'pat@private.example.com' }, PAT);
        const run = spawnSync('node', [TOOL, 'range', 'HEAD'], {
            cwd: dir,
            encoding: 'utf8',
            env: outsideGit,
        });
        expect(run.status).toBe(1);
        expect(run.stderr).toMatch(/commit [0-9a-f]{7}: the author's email isn't declared/);
        expect(run.stderr).not.toContain('private.example.com');
        const result = check(dir, 'HEAD');
        if (result.kind !== 'checked') throw new Error('expected a checked result');
        expect(result.problems).toHaveLength(1);
        expect(result.problems.map(p => describeProblem(p, false)).join('\n')).not.toContain(
            'private',
        );
    });

    it('IDENT-08: commits before the commit that added the tool are not checked', () => {
        const { dir, git, commit } = scratchRepo();
        commit({ name: 'Old Timer', email: 'old@example.com' });
        fs.mkdirSync(path.join(dir, 'tools'));
        fs.copyFileSync(TOOL, path.join(dir, 'tools/identity-check.mjs'));
        git(['add', 'tools/identity-check.mjs']);
        git(['commit', '-q', '-m', 'add the tool'], {
            GIT_AUTHOR_NAME: PAT.name,
            GIT_AUTHOR_EMAIL: PAT.email,
            GIT_COMMITTER_NAME: PAT.name,
            GIT_COMMITTER_EMAIL: PAT.email,
        });
        commit(PAT);
        /* the whole history, as CI checks a new branch */
        expect(check(dir, 'HEAD')).toEqual({ kind: 'checked', problems: [] });
        commit({ name: 'Newcomer', email: 'new@example.com' });
        const result = check(dir, 'HEAD');
        if (result.kind !== 'checked') throw new Error('expected a checked result');
        expect(result.problems).toHaveLength(2);
    });

    it('IDENT-08: a branch cut before the tool’s commit is checked in full, its own commits included', () => {
        const { dir, git, commit } = scratchRepo();
        commit({ name: 'Old Timer', email: 'old@example.com' }, PAT, 'before the tool');
        git(['checkout', '-q', '-b', 'open-branch']);
        commit({ name: 'Old Timer', email: 'old@example.com' }, PAT, 'made on the open branch');
        git(['checkout', '-q', 'main']);
        fs.mkdirSync(path.join(dir, 'tools'));
        fs.copyFileSync(TOOL, path.join(dir, 'tools/identity-check.mjs'));
        git(['add', 'tools/identity-check.mjs']);
        git(['commit', '-q', '-m', 'add the tool'], {
            GIT_AUTHOR_NAME: PAT.name,
            GIT_AUTHOR_EMAIL: PAT.email,
            GIT_COMMITTER_NAME: PAT.name,
            GIT_COMMITTER_EMAIL: PAT.email,
        });
        /* the commit before the tool is skipped, as an ancestor of the tool's commit; the open
         * branch's commit is not an ancestor of it, so it fails once the branch is checked */
        const result = check(dir, 'main..open-branch');
        if (result.kind !== 'checked') throw new Error('expected a checked result');
        expect(result.problems.map(p => [p.role, p.parts])).toEqual([
            ['author', ['email', 'name']],
        ]);
        expect(check(dir, 'main')).toEqual({ kind: 'checked', problems: [] });
    });

    it('IDENT-09: a missing or malformed .mailmap is exit 2, not a pass', () => {
        const { dir } = scratchRepo();
        fs.rmSync(path.join(dir, '.mailmap'));
        const run = () =>
            spawnSync('node', [TOOL, 'range', 'HEAD'], {
                cwd: dir,
                encoding: 'utf8',
                env: outsideGit,
            });
        expect(run().status).toBe(2);
        fs.writeFileSync(path.join(dir, '.mailmap'), '<only@example.com>\n');
        expect(run().status).toBe(2);
        expect(() => parseMailmap('<only@example.com>')).toThrow(/line 1/);
    });

    it('IDENT-09: a line that does not parse whole is refused, not read by its head', () => {
        for (const line of [
            'Ann Dev <ann@example.com> <broken',
            'Ann Dev <ann@example.com> trailing words',
            'Ann Dev <ann@example.com> <old@example.com> <third@example.com>',
        ])
            expect(() => parseMailmap(`${line}\n`)).toThrow(/line 1/);
        /* git's own forms still read: a mapped-from address, with or without its name */
        expect(
            parseMailmap(
                [
                    'Ann Dev <ann@example.com> <old@example.com>',
                    'Ann Dev <ann@example.com> Old Name <old@example.com>',
                    'Bo Dev <bo@example.com>',
                ].join('\n'),
            ).map(d => d.name),
        ).toEqual(['Ann Dev', 'Ann Dev', 'Bo Dev']);
    });

    it('IDENT-09: a .mailmap that declares nobody is exit 2, on any range', () => {
        const { dir, commit } = scratchRepo();
        commit(PAT);
        const run = (range: string) =>
            spawnSync('node', [TOOL, 'range', range], {
                cwd: dir,
                encoding: 'utf8',
                env: outsideGit,
            });
        for (const text of ['', '# only a comment\n\n']) {
            fs.writeFileSync(path.join(dir, '.mailmap'), text);
            expect(run('HEAD').status).toBe(2);
            /* an empty range is no way round it */
            expect(run('HEAD..HEAD').status).toBe(2);
        }
        expect(() => parseMailmap('# nobody\n')).toThrow(/declares no one/);
    });

    it('IDENT-09: a range git can’t read is exit 2', () => {
        const { dir, commit } = scratchRepo();
        commit(PAT);
        const run = spawnSync('node', [TOOL, 'range', 'no-such-ref..HEAD'], {
            cwd: dir,
            encoding: 'utf8',
            env: outsideGit,
        });
        expect(run.status).toBe(2);
    });

    describe('a stranger’s pull request (#898)', () => {
        const STRANGER: Who = { name: 'Sam Stranger', email: 'sam@elsewhere.example.org' };
        const MAINTAINER_PRIVATE: Who = { name: PAT.name, email: 'pat@private.example.com' };
        const runCli = (dir: string, ...args: string[]) =>
            spawnSync('node', [TOOL, ...args], { cwd: dir, encoding: 'utf8', env: outsideGit });
        const forkCheck = (dir: string, range: string) =>
            checkForkRange(range, readDeclared(dir), spawnOutside, dir);
        const roles = (result: ReturnType<typeof checkRange>) => {
            if (result.kind !== 'checked') throw new Error('expected a checked result');
            return result.problems.map(p => p.role);
        };

        it('IDENT-90: an outside author, committer and co-author pass with fork on', () => {
            const { dir, commit } = scratchRepo();
            commit(
                STRANGER,
                STRANGER,
                'a change\n\nCo-Authored-By: Kim Other <kim@elsewhere.example.org>',
            );
            expect(forkCheck(dir, 'HEAD')).toEqual({ kind: 'checked', problems: [] });
            expect(runCli(dir, 'range', 'HEAD', '--fork').status).toBe(0);
        });

        it.each([
            ['the maintainer’s name at an undeclared address', MAINTAINER_PRIVATE],
            [
                'the maintainer’s name in other case at an undeclared address',
                { name: 'pat maintainer', email: 'pat@private.example.com' },
            ],
            ['the declared address under another name', { name: STRANGER.name, email: PAT.email }],
            [
                'the address a line maps from',
                { name: STRANGER.name, email: 'old-private@example.com' },
            ],
            [
                'Claude’s address under a machine name',
                { name: 'Claude (thinkpad)', email: 'noreply@anthropic.com' },
            ],
        ])('IDENT-91: %s is refused with fork on', (_label, who) => {
            const { dir, commit } = scratchRepo();
            commit(who, STRANGER);
            expect(roles(forkCheck(dir, 'HEAD'))).toEqual(['author']);
        });

        it('IDENT-91: a co-author of ours at an undeclared address is refused with fork on', () => {
            const { dir, commit } = scratchRepo();
            commit(
                STRANGER,
                STRANGER,
                'x\n\nCo-Authored-By: Pat Maintainer <p@private.example.com>',
            );
            expect(roles(forkCheck(dir, 'HEAD'))).toEqual(['Co-Authored-By trailer']);
        });

        it('IDENT-91: the CLI refuses it with fork on, naming the commit, never the value', () => {
            const { dir, commit } = scratchRepo();
            commit(MAINTAINER_PRIVATE, STRANGER);
            const run = runCli(dir, 'range', 'HEAD', '--fork');
            expect(run.status).toBe(1);
            expect(run.stderr).toMatch(/commit [0-9a-f]{7}: the author's email isn't declared/);
            expect(run.stderr).not.toContain('private.example.com');
        });

        it('IDENT-92: without fork an outside author is refused', () => {
            const { dir, commit } = scratchRepo();
            commit(STRANGER);
            expect(runCli(dir, 'range', 'HEAD').status).toBe(1);
            expect(roles(check(dir, 'HEAD'))).toEqual(['author', 'committer']);
        });

        it('IDENT-92: without fork the maintainer’s name at an undeclared address is refused', () => {
            const { dir, commit } = scratchRepo();
            commit(MAINTAINER_PRIVATE, PAT);
            expect(runCli(dir, 'range', 'HEAD').status).toBe(1);
            expect(roles(check(dir, 'HEAD'))).toEqual(['author']);
        });

        it('IDENT-92: ident mode takes no --fork', () => {
            const { dir } = scratchRepo();
            expect(runCli(dir, 'ident', '--fork').status).toBe(2);
        });

        it('IDENT-94: an unknown argument is exit 2, so a misspelt flag never passes a range', () => {
            const { dir, commit } = scratchRepo();
            commit(STRANGER);
            expect(runCli(dir, 'range', 'HEAD', '--forks').status).toBe(2);
            expect(runCli(dir, 'range', '--fork', 'HEAD').status).toBe(2);
            expect(runCli(dir, 'range', 'HEAD', '--merged-forks', '--fork').status).toBe(2);
            expect(runCli(dir, 'range', '--merged-forks', 'HEAD').status).toBe(2);
        });

        describe('after the pull request merged (a push, --merged-forks)', () => {
            const REPO = 'Owner/mabelguide';
            type Pull = {
                merged_at: string | null;
                head: { repo: { full_name: string } | null };
            };
            const MERGED_FORK: Pull = {
                merged_at: '2026-12-28T10:00:00Z',
                head: { repo: { full_name: 'sam/mabelguide' } },
            };
            const pushCheck = (dir: string, lookup: (sha: string) => Promise<Pull[]>) =>
                checkMergedForkRange('HEAD', readDeclared(dir), {
                    lookup,
                    repository: REPO,
                    spawn: spawnOutside,
                    cwd: dir,
                });
            const counting = (answer: (sha: string) => Promise<Pull[]>) => {
                const asked: string[] = [];
                return {
                    asked,
                    lookup: (sha: string) => {
                        asked.push(sha);
                        return answer(sha);
                    },
                };
            };

            it('IDENT-95: a merged outside commit passes a push range', async () => {
                const { dir, commit } = scratchRepo();
                commit(STRANGER, { name: 'GitHub', email: 'noreply@github.com' });
                const { lookup, asked } = counting(() => Promise.resolve([MERGED_FORK]));
                expect(await pushCheck(dir, lookup)).toEqual({ kind: 'checked', problems: [] });
                expect(asked).toHaveLength(1);
            });

            it('IDENT-95: beside it, one of ours at an undeclared address is still refused, pull request or not', async () => {
                const { dir, commit } = scratchRepo();
                commit(STRANGER);
                commit(MAINTAINER_PRIVATE);
                const { lookup, asked } = counting(() => Promise.resolve([MERGED_FORK]));
                const result = await pushCheck(dir, lookup);
                expect(roles(result)).toEqual(['author', 'committer']);
                expect(asked).toHaveLength(1);
            });

            it('IDENT-95: a pull request from this repository, or unmerged, passes nothing', async () => {
                const { dir, commit } = scratchRepo();
                commit(STRANGER);
                for (const pulls of [
                    [
                        {
                            merged_at: '2026-12-28T10:00:00Z',
                            head: { repo: { full_name: 'owner/MABELGUIDE' } },
                        },
                    ],
                    [{ merged_at: null, head: { repo: { full_name: 'sam/mabelguide' } } }],
                ])
                    expect(roles(await pushCheck(dir, () => Promise.resolve(pulls)))).toEqual([
                        'author',
                        'committer',
                    ]);
            });

            it('IDENT-95: a deleted fork counts only when merged into the default branch', () => {
                const gone = (ref: string) => ({
                    merged_at: '2026-12-28T10:00:00Z',
                    head: { repo: null },
                    base: { ref, repo: { default_branch: 'main' } },
                });
                expect(isMergedForkPull(gone('main'), REPO)).toBe(true);
                expect(isMergedForkPull(gone('other'), REPO)).toBe(false);
            });

            it('IDENT-96: a lookup that throws, or finds no pull request, refuses', async () => {
                const { dir, commit } = scratchRepo();
                commit(STRANGER);
                const boom = (): Promise<Pull[]> => {
                    return Promise.reject(new Error('network down'));
                };
                for (const lookup of [boom, () => Promise.resolve<Pull[]>([])])
                    expect(roles(await pushCheck(dir, lookup))).toEqual(['author', 'committer']);
            });

            it('IDENT-96: a push of declared commits asks nothing', async () => {
                const { dir, commit } = scratchRepo();
                commit(PAT);
                commit(PAT, { name: 'GitHub', email: 'noreply@github.com' });
                const { lookup, asked } = counting(() => Promise.resolve([MERGED_FORK]));
                expect(await pushCheck(dir, lookup)).toEqual({ kind: 'checked', problems: [] });
                expect(asked).toHaveLength(0);
            });

            it('IDENT-96: the GitHub lookup asks for the commit’s pulls, and fails on no token or a non-200', async () => {
                const calls: { url: string; headers: Record<string, string> }[] = [];
                const answer =
                    (status: number) =>
                    (url: string, init: { headers: Record<string, string> }) => {
                        calls.push({ url, headers: init.headers });
                        return Promise.resolve({
                            status,
                            json: () => Promise.resolve([MERGED_FORK]),
                        });
                    };
                const env = { GH_TOKEN: 'test-token', GITHUB_REPOSITORY: REPO };
                expect(await githubPullsLookup(env, answer(200))('abc123')).toEqual([MERGED_FORK]);
                expect(calls[0]?.url).toBe(
                    `https://api.github.com/repos/${REPO}/commits/abc123/pulls`,
                );
                expect(calls[0]?.headers.Accept).toBe('application/vnd.github+json');
                await expect(githubPullsLookup(env, answer(404))('abc123')).rejects.toThrow(/404/);
                await expect(
                    githubPullsLookup({ GITHUB_REPOSITORY: REPO }, answer(200))('abc123'),
                ).rejects.toThrow(/GH_TOKEN/);
            });
        });
    });
});
