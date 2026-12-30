import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { initPlugin } from '../packages/sdk/build/init-plugin.mjs';
import { SDK_API } from '../packages/sdk/src/index.js';
import {
    applyPlan,
    classify,
    ENTRY_POINTS,
    planRepo,
    pluginReposIn,
    skippedRepos,
    withoutSkipped,
} from '../tools/plugin-claude-sync.mjs';

const write = (dir: string, file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
};

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer
 * repo (secret-check.test.ts) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);
const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd,
        env: outsideGit,
        stdio: 'ignore',
    });

describe('plugin-claude-sync', () => {
    it('visits each plugin repo once, not again through a link under an old name', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-repos-'));
        write(root, 'gameslate-ps1/plugin/manifest.json', '{}');
        write(root, 'gameslate-n64/plugin/manifest.json', '{}');
        for (const repo of ['gameslate-ps1', 'gameslate-n64'])
            git(path.join(root, repo), 'init', '-q');
        write(root, 'gameslate-notes/readme.md', 'not a plugin');
        fs.symlinkSync(path.join(root, 'gameslate-ps1'), path.join(root, 'gameslate-psx'));
        expect(
            pluginReposIn(root)
                .map(d => path.basename(d))
                .sort(),
        ).toEqual(['gameslate-n64', 'gameslate-ps1']);
    });

    it('PCSYNC-12: visits a repo under either name, and nothing under any other', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-repos-'));
        for (const repo of ['gameslate-n64', 'mabelguide-blasphemous', 'other-ps1', 'gameslate']) {
            write(root, `${repo}/plugin/manifest.json`, '{}');
            git(path.join(root, repo), 'init', '-q');
        }
        /* a renamed folder with its old name left as a link: one repo */
        fs.symlinkSync(
            path.join(root, 'mabelguide-blasphemous'),
            path.join(root, 'gameslate-blasphemous'),
        );
        expect(
            pluginReposIn(root)
                .map(d => path.basename(d))
                .sort(),
        ).toEqual(['gameslate-n64', 'mabelguide-blasphemous']);
    });

    it.each(['gameslate-ps1', 'mabelguide-ps1'])(
        'PCSYNC-13: --skip %s leaves the repo out under either name',
        skip => {
            const repos = ['/p/mabelguide-ps1', '/p/gameslate-ps1', '/p/mabelguide-ps3'];
            expect(withoutSkipped(repos, skippedRepos(['--skip', skip]))).toEqual([
                '/p/mabelguide-ps3',
            ]);
        },
    );

    it("visits a repo's main checkout, not a worktree of it left beside it", () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-repos-'));
        const repo = path.join(root, 'gameslate-ps1');
        write(repo, 'plugin/manifest.json', '{}');
        git(repo, 'init', '-q');
        git(repo, 'add', '.');
        git(repo, 'commit', '-q', '-m', 'manifest');
        git(
            repo,
            'worktree',
            'add',
            '-q',
            '-b',
            'comp5',
            path.join(root, 'gameslate-ps1-comp5-wt'),
        );
        /* the worktree is a whole checkout, manifest and all: only its `.git` file tells it apart */
        expect(fs.existsSync(path.join(root, 'gameslate-ps1-comp5-wt/plugin/manifest.json'))).toBe(
            true,
        );
        expect(pluginReposIn(root).map(d => path.basename(d))).toEqual(['gameslate-ps1']);
    });

    it.each([
        ['same', 'v3', 'v3'],
        ['missing', 'v3', undefined],
        ['older', 'v3', 'v1'],
        ['edited', 'v3', 'mine'],
    ] as const)('calls a copy %s', (state, template, copy) => {
        expect(classify(template, copy, ['v1', 'v2'])).toBe(state);
    });

    it('updates older and missing copies, and never overwrites an edited one', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-claude-'));
        const tpl = path.join(root, 'template');
        const repo = path.join(root, 'repo');
        write(tpl, 'skills/a/SKILL.md', 'a3');
        write(tpl, 'skills/b/SKILL.md', 'b3');
        write(tpl, 'agents/c.md', 'c1');
        write(repo, 'skills/a/SKILL.md', 'a1');
        write(repo, 'skills/b/SKILL.md', 'b-local');
        const earlier = { 'skills/a/SKILL.md': ['a1', 'a2'], 'skills/b/SKILL.md': ['b1'] };
        const plan = planRepo(tpl, repo, f => earlier[f as keyof typeof earlier] ?? []);
        expect(plan).toEqual([
            { file: 'agents/c.md', state: 'missing' },
            { file: 'skills/a/SKILL.md', state: 'older' },
            { file: 'skills/b/SKILL.md', state: 'edited' },
        ]);
        expect(applyPlan(tpl, repo, plan)).toEqual(['agents/c.md', 'skills/a/SKILL.md']);
        const read = (f: string) => fs.readFileSync(path.join(repo, f), 'utf8');
        expect([read('agents/c.md'), read('skills/a/SKILL.md'), read('skills/b/SKILL.md')]).toEqual(
            ['c1', 'a3', 'b-local'],
        );
    });

    /* the entry points sit at a repo's root under their real names, at the template's root
     * under `*.plugin.md` (an agent working on the sdk would read them as its own) */
    it('keeps the entry points at the repo root, renamed, and only those', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-claude-'));
        const tpl = path.join(root, 'template');
        const repo = path.join(root, 'repo');
        write(tpl, 'AGENTS.plugin.md', 'agents2');
        write(tpl, 'CLAUDE.plugin.md', 'claude1');
        write(tpl, 'GEMINI.plugin.md', 'gemini1');
        write(tpl, 'README.md', 'not an entry point');
        write(repo, 'AGENTS.md', 'agents1');
        write(repo, 'CLAUDE.md', 'claude1');
        const targetOf = (f: string) => ENTRY_POINTS.get(f) ?? f;
        const files = [...ENTRY_POINTS.keys()];
        const plan = planRepo(tpl, repo, f => (f === 'AGENTS.plugin.md' ? ['agents1'] : []), {
            files,
            targetOf,
        });
        expect(plan).toEqual([
            { file: 'AGENTS.plugin.md', state: 'older' },
            { file: 'CLAUDE.plugin.md', state: 'same' },
            { file: 'GEMINI.plugin.md', state: 'missing' },
        ]);
        applyPlan(tpl, repo, plan, { targetOf });
        const read = (f: string) => fs.readFileSync(path.join(repo, f), 'utf8');
        expect([read('AGENTS.md'), read('GEMINI.md')]).toEqual(['agents2', 'gemini1']);
        expect(fs.readdirSync(repo).sort()).toEqual(['AGENTS.md', 'CLAUDE.md', 'GEMINI.md']);
    });
});

const TEMPLATE = path.resolve(import.meta.dirname, '../packages/sdk/template');

function scaffold(): string {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'p');
    const opts = { name: 'P', sdkApi: SDK_API, sdkVersion: '1.0.0', coreVersion: '2.3.0' };
    initPlugin({ ...opts, dir, id: 'p' });
    return dir;
}

describe("a new plugin's agent kit", () => {
    /* Why: until 2026-12-13 plugin repos had no entry point an agent reads, and gameslate-ps1,
     * written by another tool, broke the rules its .claude/ carried */
    it('gives a new plugin the entry points under the names the sync keeps them by', () => {
        const dir = scaffold();
        for (const [source, target] of ENTRY_POINTS)
            expect(fs.readFileSync(path.join(dir, target), 'utf8')).toBe(
                fs.readFileSync(path.join(TEMPLATE, source), 'utf8'),
            );
        expect(fs.readdirSync(dir).filter(f => f.endsWith('.plugin.md'))).toEqual([]);
        for (const pointer of ['CLAUDE.md', 'GEMINI.md'])
            expect(fs.readFileSync(path.join(dir, pointer), 'utf8')).toMatch(
                /^@(\.\/)?AGENTS\.md$/m,
            );
    });

    /* the review the core gives gameslate-n64, in every plugin repo (unattended-work.md) */
    it('gives a new plugin the review lenses and a review command that runs every one', () => {
        const dir = scaffold();
        const agents = path.join(dir, '.claude/agents');
        const lenses = fs.readdirSync(agents).filter(f => /^review-.+\.md$/.test(f));
        expect(lenses.sort()).toEqual(
            [
                'correctness',
                'data-licensing',
                'evidence',
                'fail-loud',
                'security',
                'test-quality',
                'type-safety',
            ].map(l => `review-${l}.md`),
        );
        const review = fs.readFileSync(path.join(dir, '.claude/commands/review.md'), 'utf8');
        for (const lens of lenses) {
            const name = lens.replace(/\.md$/, '');
            expect(fs.readFileSync(path.join(agents, lens), 'utf8')).toMatch(
                new RegExp(
                    `^---\\nname: ${name}\\ndescription: .+\\ntools: Read, Bash, Grep, Glob\\n---\\n`,
                ),
            );
            expect(review).toContain(`\`${name}\``);
        }
        expect(review).toMatch(/without slash commands/);
        const agentsMd = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
        expect(agentsMd).toContain('.claude/commands/review.md');
    });
});
