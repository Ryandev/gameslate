import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';
import { manifestNotes } from '../tools/release-manifest.mjs';
import { installWays } from '../tools/release-notes.mjs';
import { AREAS_FILE, DOWNLOAD_PICTURE } from '../tools/release-page.mjs';

/* the core's own half of the release's page (docs/specs/release-page.md): its areas, its tag's
 * message, and the two release workflows */

const ROOT = path.resolve(import.meta.dirname, '..');
const TOOL = path.join(ROOT, 'tools/release-page.mjs');
const Areas = z.object({
    name: z.string(),
    areas: z.array(
        z.object({ id: z.string(), title: z.string(), paths: z.array(z.string()).min(1) }),
    ),
});
const readAreas = () =>
    Areas.parse(JSON.parse(fs.readFileSync(path.join(ROOT, AREAS_FILE), 'utf8')));

const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

let repo = '';
beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-release-core-'));
});
afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd: repo,
        env: outsideGit,
        encoding: 'utf8',
        stdio: 'pipe',
    });
const commit = (subject: string, files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
        fs.writeFileSync(path.join(repo, file), text);
    }
    git('add', '-A');
    git('commit', '-q', '-m', subject);
};
const runTool = (tool: string, args: string[]) =>
    spawnSync(process.execPath, [tool, ...args, '--repo', repo], {
        env: outsideGit,
        encoding: 'utf8',
    });
const run = (...args: string[]) => runTool(TOOL, args);
const print = (version: string) => runTool(path.join(ROOT, 'tools/release-print.mjs'), [version]);

const NOTES = `# The Map opens faster

Do this first: Unpack the new zip by hand.

## The Map

- It opens at once.

## Chat

- Answers name the room.

Lessons: tests.md
`;
const MESSAGE = `The Map opens faster.

Do this first: Unpack the new zip by hand.

Chat:
- Answers name the room.

The Map:
- It opens at once.
`;

/* a core at 2.4.2, then a change to the Map and to Chat */
function core(picture: Record<string, string> = { [DOWNLOAD_PICTURE]: 'a picture' }) {
    git('init', '-q');
    git('remote', 'add', 'origin', 'https://github.com/o/r');
    commit('first', {
        'package.json': '{"version":"2.4.2"}',
        [AREAS_FILE]: fs.readFileSync(path.join(ROOT, AREAS_FILE), 'utf8'),
        ...picture,
    });
    git('tag', '-a', 'v2.4.2', '-m', 'Old notes.');
    commit('feat(web): the Map', {
        'packages/web/src/map/a.ts': 'x',
        'packages/web/src/chat/a.ts': 'x',
        'packages/web/src/ai/a.test.ts': 'x',
        'packages/web/src/spoilers/a.test.ts': 'x',
        'packages/sources/src/a.ts': 'x',
    });
}

describe("the core's notes", () => {
    it('RELPAGE-10: every area names folders or files the repo has', () => {
        const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split(
            '\n',
        );
        const { areas } = readAreas();
        for (const { title, paths } of areas)
            for (const p of paths)
                expect(
                    files.some(f => f.startsWith(p)),
                    `${title}: ${p}`,
                ).toBe(true);
        expect(new Set(areas.map(a => a.id)).size).toBe(areas.length);
    });

    it('RELPAGE-10: its headings are areas: a changed one is asked for, a test or a shared folder is not', () => {
        core();
        const file = path.join(repo, 'release-notes/2.5.0.md');
        fs.writeFileSync(file, NOTES);
        expect(run('check', '2.5.0').stderr).toBe('');
        fs.writeFileSync(file, NOTES.replace(/## Chat[^#]*(?=Lessons)/, ''));
        expect(run('check', '2.5.0').stderr).toContain("Chat changed since 2.4.2 and isn't in");
        /* a change outside every area may be named, and needn't be: here packages/sources */
        const everywhere = NOTES.replace('Lessons', '## Everywhere in Mabel\n\n- x\n\nLessons');
        fs.writeFileSync(file, everywhere);
        expect(run('check', '2.5.0').stderr).toBe('');
        git('tag', 'v2.4.3');
        commit('fix(web): only areas, tests and docs', {
            'packages/web/src/map/a.ts': 'y',
            'packages/web/src/chat/a.ts': 'y',
            'packages/web/src/banners/a.test.ts': 'y',
            'packages/sdk/template/tools/x.mjs': 'y',
            'packages/drive/src/a.ts': 'y',
            'tools/x.mjs': 'y',
        });
        fs.writeFileSync(file, everywhere);
        expect(run('check', '2.5.0').stderr).toContain('"Everywhere in Mabel" is no area here');
        fs.writeFileSync(file, NOTES);
        expect(run('check', '2.5.0').stderr).toBe('');
        git('tag', '-d', 'v2.4.3');
        fs.writeFileSync(file, NOTES.replace('## Chat', '## All games'));
        expect(run('check', '2.5.0').stderr).toContain(
            '"All games" is no area here: Everywhere in Mabel, The Map,',
        );
    });

    it('RELPAGE-11: the tag’s message is made from the notes, and the release refuses a tag that says otherwise', () => {
        core();
        commit('chore(release): 2.5.0', {
            'package.json': '{"version":"2.5.0"}',
            'release-notes/2.5.0.md': NOTES,
        });
        const message = run('tag-message', '2.5.0');
        expect(message.stdout).toBe(MESSAGE);
        const file = path.join(repo, 'message');
        fs.writeFileSync(file, message.stdout);
        git('tag', '-a', 'v2.5.0', '-F', file);
        expect(manifestNotes(repo, ['--tag', 'v2.5.0']).trim()).toBe(MESSAGE.trim());
        git('tag', '-a', '-f', 'v2.5.0', '-m', 'Something else.');
        expect(() => manifestNotes(repo, ['--tag', 'v2.5.0'])).toThrow(
            /v2\.5\.0's message isn't what release-notes\/2\.5\.0\.md says.*tag-message 2\.5\.0/,
        );
        git('tag', '-a', 'v2.5.1', '-m', 'No notes.');
        expect(() => manifestNotes(repo, ['--tag', 'v2.5.1'])).toThrow(
            /has no release-notes\/2\.5\.1\.md/,
        );
    });

    it('RELPAGE-11: a tag message over what Settings takes is refused before the tag', () => {
        core();
        /* five bullets each under the line limit (RELPAGE-05), together over the tag's */
        const bullets = Array.from({ length: 5 }, () => `- It opens. ${'Yes. '.repeat(180)}`);
        const long = NOTES.replace('- It opens at once.', bullets.join('\n'));
        fs.writeFileSync(path.join(repo, 'release-notes/2.5.0.md'), long);
        const r = run('tag-message', '2.5.0');
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('over 4000 characters');
        expect(run('check', '2.5.0').status).toBe(1);
    });

    it('RELPAGE-12: a rehearsal makes a page with stand-in words, and with the next release’s once they are in', () => {
        core();
        const out = path.join(repo, 'page');
        const title = () => {
            const r = run('page', '--rehearsal', '--out', out);
            expect(r.stderr).toBe('');
            return fs.readFileSync(path.join(out, 'title.txt'), 'utf8').trim();
        };
        expect(title()).toBe('Mabel 2.4.3: Rehearsal, not a release');
        expect(fs.readFileSync(path.join(out, 'body.md'), 'utf8')).toContain('feat(web): the Map');
        commit('chore(release): 2.5.0', {
            'package.json': '{"version":"2.5.0"}',
            'release-notes/2.5.0.md': NOTES,
        });
        expect(title()).toBe('Mabel 2.5.0: The Map opens faster');
        commit('bad notes', { 'release-notes/2.5.0.md': '# T\n' });
        expect(run('page', '--rehearsal', '--out', out).status).toBe(1);
        /* once it is out, later changes are not its notes' to name */
        git('tag', 'v2.5.0');
        expect(title()).toBe('Mabel 2.5.1: Rehearsal, not a release');
    });
});

describe("the core's page says how to install it", () => {
    const release = () =>
        commit('chore(release): 2.5.0', {
            'package.json': '{"version":"2.5.0"}',
            'release-notes/2.5.0.md': NOTES,
        });
    const PAGE = (at: string, slug = 'o/r') =>
        `## Install

**Windows**

<a href="https://github.com/${slug}/releases/download/v2.5.0/Mabel-2.5.0-Setup.exe"><img src="https://raw.githubusercontent.com/${slug}/${at}/docs/pictures/download-windows.png" alt="Download Mabel for Windows" width="290" height="52"></a>

Windows says "unknown publisher": click **More info**, then **Run anyway**.

**Linux:** paste this line into a terminal.

\`\`\`
curl -fsSL https://raw.githubusercontent.com/${slug}/v2.5.0/deploy/linux/install.sh | sh
\`\`\`

## What's new

**Do this first:** Unpack the new zip by hand.

### Chat

- Answers name the room.

### The Map

- It opens at once.

<details>
<summary>Every change since 2.4.2</summary>

<pre>
chore(release): 2.5.0
feat(web): the Map
</pre>

[Compare 2.4.2 with 2.5.0](https://github.com/${slug}/compare/v2.4.2...v2.5.0)

</details>
`;

    it('RELPAGE-15: Install first, with that release’s own files, then the notes, and none of it in the tag', () => {
        core();
        release();
        git('tag', 'v2.5.0');
        const out = path.join(repo, 'page');
        expect(run('page', '--tag', 'v2.5.0', '--out', out).stderr).toBe('');
        expect(fs.readFileSync(path.join(out, 'body.md'), 'utf8')).toBe(PAGE('v2.5.0'));
        expect(run('tag-message', '2.5.0').stdout).toBe(MESSAGE);
        expect(MESSAGE).not.toMatch(/Install|What's new|curl|Setup\.exe/);
    });

    it('RELPAGE-15: a release without the button’s picture is refused, a rehearsal’s too', () => {
        core({});
        release();
        const out = path.join(repo, 'page');
        for (const which of [['--tag', 'v2.5.0'], ['--rehearsal']]) {
            const r = run('page', ...which, '--out', out);
            expect(r.status).toBe(1);
            expect(r.stderr).toContain(`no ${DOWNLOAD_PICTURE}`);
        }
        expect(fs.existsSync(out)).toBe(false);
        /* and said before the tag, when it is checked */
        const checked = run('check', '2.5.0');
        expect([checked.status, checked.stdout]).toEqual([1, '']);
        expect(checked.stderr).toContain(`no ${DOWNLOAD_PICTURE}`);
    });

    it('RELPAGE-15: the picture is here, and the Linux line is the README’s', () => {
        expect(fs.existsSync(path.join(ROOT, DOWNLOAD_PICTURE))).toBe(true);
        const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
        const version = /\/v(\d+\.\d+\.\d+)\/deploy\//.exec(readme)?.[1] ?? '';
        const { linuxLine } = installWays({ slug: 'mabelguide/mabelguide', version });
        expect(readme.split('\n')).toContain(linuxLine);
    });

    it('RELPAGE-16: prints the page of a release already out, as it was at its tag', () => {
        core();
        release();
        git('tag', 'v2.5.0');
        commit('fix(web): later', {
            'packages/web/src/map/a.ts': 'z',
            'release-notes/2.5.0.md': '# Other words\n',
        });
        const r = print('2.5.0');
        expect(r.stderr).toBe('');
        /* under the project's own name, whatever the clone's origin still says */
        expect(r.stdout).toBe(PAGE('v2.5.0', 'mabelguide/mabelguide'));
    });

    it('RELPAGE-16: a release from before the picture links it at the commit that brought it in', () => {
        core({});
        release();
        git('tag', 'v2.5.0');
        expect(print('2.5.0').stderr).toContain(`no ${DOWNLOAD_PICTURE}`);
        commit('feat(tools): the button', { [DOWNLOAD_PICTURE]: 'a picture' });
        const brought = git('rev-parse', 'HEAD').trim();
        commit('docs: later', { 'docs/x.md': 'x' });
        expect(print('2.5.0').stdout).toBe(PAGE(brought, 'mabelguide/mabelguide'));
    });

    it('RELPAGE-16: refuses a version that is no release, and one that never reached anybody', () => {
        core();
        release();
        expect(print('2.5.0').stderr).toContain('there is no tag v2.5.0');
        git('tag', 'v2.5.0');
        commit('docs: the failed one', {
            'release-notes/never-released.json': '{ "v2.5.0": "the audit stopped it" }',
        });
        const r = print('2.5.0');
        expect([r.status, r.stdout]).toEqual([1, '']);
        expect(r.stderr).toContain('v2.5.0 was never released');
        expect(print('2.4').stderr).toContain('"2.4" is no release here');
    });
});

describe('the release workflows', () => {
    it('RELPAGE-12: every workflow here that makes a release has the page, but the build dependency’s', () => {
        const dir = path.join(ROOT, '.github/workflows');
        const releasing = fs
            .readdirSync(dir)
            .filter(f => fs.readFileSync(path.join(dir, f), 'utf8').includes('gh release create'));
        expect(releasing.sort()).toEqual(['koffi-release.yml', 'release.yml']);
    });
});

interface Step {
    name?: string;
    run?: string;
    uses?: string;
    env?: Record<string, string>;
    with?: Record<string, unknown>;
}
const workflows: [string, string][] = [
    ['the core', '.github/workflows/release.yml'],
    ['the plugin template', 'packages/sdk/template/github/workflows/release.yml'],
];

describe.each(workflows)('%s’s release workflow', (_what, file) => {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const jobs: Record<string, { needs?: string | string[]; steps: Step[] }> = parse(text).jobs;
    const publish = jobs['publish']?.steps ?? [];
    const release = publish.find(s => s.name === 'Publish the release');

    it('RELPAGE-12: a job of its own makes the page, with the whole history and nothing installed, before any dependency runs; publish only uploads it', () => {
        const page = jobs['page']?.steps ?? [];
        expect(page.map(s => s.uses?.split('@')[0]).filter(Boolean)).toEqual([
            'actions/checkout',
            'actions/upload-artifact',
        ]);
        expect(page[0]?.with).toMatchObject({ 'fetch-depth': 0, 'persist-credentials': false });
        expect(JSON.stringify(page)).not.toMatch(/yarn|npm|npx|corepack|secrets/);
        expect(page.map(s => s.run)).toContain(
            'node tools/release-page.mjs page --tag "$GITHUB_REF_NAME" --out page',
        );
        expect(jobs['page']).not.toHaveProperty('needs');
        expect(jobs['page']).not.toHaveProperty('permissions');
        /* a release whose notes don't fit stops before the build, and so before the sign job asks */
        expect(jobs['build']?.needs).toBe('page');
        expect(JSON.stringify(jobs['build'])).not.toContain('release-page');
        expect([jobs['publish']?.needs].flat()).toContain('page');
        const upload = page.find(s => s.with?.['name'] === 'page');
        expect(upload?.with).toMatchObject({ 'if-no-files-found': 'error' });
        expect(publish.filter(s => s.uses).map(s => s.uses?.split('@')[0])).toEqual(
            publish.filter(s => s.uses).map(() => 'actions/download-artifact'),
        );
        expect(publish.some(s => s.with?.['name'] === 'page')).toBe(true);
        expect(JSON.stringify(publish)).not.toMatch(/node |yarn|tools\//);
        expect(text).not.toContain('--generate-notes');
    });

    it('RELPAGE-12: a hostile title reaches gh as one argument, and no page stops the release', () => {
        const bin = path.join(repo, 'bin');
        fs.mkdirSync(bin);
        fs.writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\nprintf "%s\\n" "$@" > args\n', {
            mode: 0o755,
        });
        const title = `--draft "; touch owned; $(touch owned) \`touch owned\` 'x`;
        const go = () =>
            spawnSync(
                'bash',
                ['--noprofile', '--norc', '-eo', 'pipefail', '-c', release?.run ?? ''],
                {
                    cwd: repo,
                    env: { PATH: `${bin}:${process.env['PATH'] ?? ''}`, GITHUB_REF_NAME: 'v1.0.0' },
                    encoding: 'utf8',
                },
            ).status;
        expect(go()).not.toBe(0);
        expect(fs.existsSync(path.join(repo, 'args'))).toBe(false);
        fs.mkdirSync(path.join(repo, 'page'));
        fs.writeFileSync(path.join(repo, 'page/title.txt'), `${title}\n`);
        expect(go()).toBe(0);
        const args = fs.readFileSync(path.join(repo, 'args'), 'utf8').trimEnd().split('\n');
        expect(args.slice(0, 3)).toEqual(['release', 'create', 'v1.0.0']);
        /* the core's also says --latest, held by release-workflow.test.ts */
        expect(args.filter(a => a !== '--latest').slice(-4)).toEqual([
            '--title',
            title,
            '--notes-file',
            'page/body.md',
        ]);
        expect(fs.existsSync(path.join(repo, 'owned'))).toBe(false);
        /* nor is any expression pasted into the script */
        expect(release?.run).not.toContain('${{');
    });
});
