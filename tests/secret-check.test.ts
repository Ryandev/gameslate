import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * The token check the pre-commit hook and CI share (`tools/secret-check.sh` over
 * `tools/secret-patterns.ere`; security audit 2026-12-12, L5). The same file is the core's
 * `tests/secret-check.test.ts` and the plugin template's `plugin/secret-check.test.ts`; the
 * template test fails when they differ.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TOOLS = ['secret-check.sh', 'secret-patterns.ere'];

/* letters and digits of the given length, for a key's random part */
const random = (n: number) => 'aB3xY9'.repeat(n).slice(0, n);
/* built here, so this file holds nothing a token check would match */
const KEYS: Array<[string, string]> = [
    ['npm', ['npm', random(36)].join('_')],
    ['GitHub', ['ghp', random(36)].join('_')],
    ['GitHub fine-grained', ['github', 'pat', `${random(22)}_${random(59)}`].join('_')],
    ['Anthropic', ['sk', 'ant', 'api03', random(80)].join('-')],
    ['OpenRouter', ['sk', 'or', 'v1', random(64)].join('-')],
    ['OpenAI project', ['sk', 'proj', `${random(40)}_${random(40)}`].join('-')],
    ['OpenAI', ['sk', random(48)].join('-')],
    ['Google', ['AIza', random(35)].join('')],
];
const ORDINARY = [
    'scikit-learn (sk-learn) and risk-free tasks',
    'Hayao AIzawa, npm_config_registry, the ghp_ prefix, github_pat_ tokens',
    'sk-ant- keys start like this; sk-proj-short; sk-or-v1-abc',
    `a hash: ${random(64)}`,
];

/* the tests' own repositories: none of the GIT_* a pre-commit hook sets (GIT_INDEX_FILE names the
 * outer repo's index, whose objects a test repo hasn't got). Why: on 2026-12-14 the whole check
 * run inside mabelguide-gamecube's first commit failed 20 of these tests on "invalid object" */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

/* a scratch repo with the check, and the repo's own hook cut off after its token check */
function scratchRepo(): { dir: string; hook: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-secrets-'));
    execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
    fs.mkdirSync(path.join(dir, 'tools'));
    for (const file of TOOLS) {
        fs.copyFileSync(path.join(ROOT, 'tools', file), path.join(dir, 'tools', file));
    }
    const lines = fs.readFileSync(path.join(ROOT, '.githooks/pre-commit'), 'utf8').split('\n');
    const end = lines.findIndex(l => l.includes('tools/secret-check.sh staged'));
    expect(end).toBeGreaterThan(0);
    const hook = path.join(dir, 'hook.sh');
    fs.writeFileSync(hook, [...lines.slice(0, end + 1), 'exit 0', ''].join('\n'));
    return { dir, hook };
}

function run(dir: string, args: string[], env: Record<string, string> = {}) {
    const r = spawnSync('sh', args, {
        cwd: dir,
        encoding: 'utf8',
        env: { ...outsideGit, ...env },
    });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr.trim() };
}

const git = (dir: string, args: string[]) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: outsideGit }).trim();

/* a commit of one file's text, made without hooks or signing; returns its id */
function commitFile(dir: string, file: string, text: string): string {
    fs.writeFileSync(path.join(dir, file), text);
    git(dir, ['add', file]);
    const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
    const quiet = ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false'];
    git(dir, [...who, ...quiet, 'commit', '-q', '-m', file]);
    return git(dir, ['rev-parse', 'HEAD']);
}

/* the CI step's script, as the workflow runs it */
function ciTokenStep(): string {
    const lines = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8').split('\n');
    const name = lines.findIndex(l =>
        l.includes('No token-shaped text in the tree or the new commits'),
    );
    const start = lines.findIndex((l, i) => i > name && l.trim() === 'run: |') + 1;
    expect(name).toBeGreaterThan(-1);
    expect(start).toBeGreaterThan(name + 1);
    const indent = (lines[start] ?? '').search(/\S/);
    const body: string[] = [];
    for (const line of lines.slice(start)) {
        if (line.trim() !== '' && line.search(/\S/) < indent) break;
        body.push(line.slice(indent));
    }
    return body.join('\n');
}

/* every test makes a scratch repo and runs git and the check through the shell, synchronously:
 * about 100 ms each here, past vitest's 5 s in a loaded full check (2026-12-16). Room, not a
 * budget (testing.md, "Time under load") */
const ROOM = { timeout: 30_000 };

describe('the token check', ROOM, () => {
    const { dir, hook } = scratchRepo();
    const staged = (text: string) => {
        fs.writeFileSync(path.join(dir, 'notes.ts'), `${text}\n`);
        execFileSync('git', ['add', 'notes.ts'], { cwd: dir, env: outsideGit });
        try {
            return { hook: run(dir, [hook]), tree: run(dir, ['tools/secret-check.sh', 'tree']) };
        } finally {
            execFileSync('git', ['rm', '-q', '--cached', 'notes.ts'], {
                cwd: dir,
                env: outsideGit,
            });
        }
    };

    it.each(KEYS)('refuses a staged %s key, in the hook and in the tree', (_name, key) => {
        const { hook, tree } = staged(`const key = '${key}';`);
        expect(hook.status).toBe(1);
        expect(hook.stderr).toBe(
            'pre-commit: the staged changes contain something shaped like a token; remove it.',
        );
        expect(tree.status).toBe(1);
        /* the file is named; the key is never printed */
        expect(tree.stdout).toBe('notes.ts\n');
        expect(tree.stderr).not.toContain(key);
    });

    it.each(ORDINARY)('lets ordinary text through: %s', text => {
        expect(staged(text)).toEqual({
            hook: { status: 0, stdout: '', stderr: '' },
            tree: { status: 0, stdout: '', stderr: '' },
        });
    });

    it("can't check without its patterns, and says so", () => {
        const bare = scratchRepo();
        fs.rmSync(path.join(bare.dir, 'tools/secret-patterns.ere'));
        expect(run(bare.dir, [bare.hook]).status).toBe(1);
        expect(run(bare.dir, ['tools/secret-check.sh', 'tree'])).toMatchObject({
            status: 2,
            stderr: expect.stringContaining('missing or empty') as unknown,
        });
    });

    it("can't check when git can't read what's staged, and says so", () => {
        const corrupt = path.join(dir, 'corrupt-index');
        fs.writeFileSync(corrupt, 'not an index');
        expect(run(dir, ['tools/secret-check.sh', 'staged'], { GIT_INDEX_FILE: corrupt })).toEqual(
            expect.objectContaining({ status: 2 }),
        );
    });

    it('finds nothing in this repo', () => {
        expect(run(ROOT, ['tools/secret-check.sh', 'tree']).status).toBe(0);
    });
});

describe("the token check whatever the user's git config or the file's type", ROOM, () => {
    const key = KEYS[0]?.[1] ?? '';

    it.each([
        ['color.ui', 'always'],
        ['color.diff', 'always'],
        ['diff.external', 'true'],
    ])('refuses a staged key with %s=%s set', (setting, value) => {
        const { dir, hook } = scratchRepo();
        git(dir, ['config', setting, value]);
        fs.writeFileSync(path.join(dir, 'notes.ts'), `const key = '${key}';\n`);
        git(dir, ['add', 'notes.ts']);
        expect(run(dir, [hook]).status).toBe(1);
    });

    it.each([
        ['marked binary', 'notes.dat', `const key = '${key}';\n`, '*.dat binary\n'],
        ['with diff turned off', 'notes.dat', `const key = '${key}';\n`, '*.dat -diff\n'],
        ['a real binary', 'blob.bin', `\u0000\u0001\u0002\n${key}\n\u0000`, ''],
    ])('refuses a key in a file %s, staged and in the tree', (_name, file, text, attributes) => {
        const { dir, hook } = scratchRepo();
        if (attributes) {
            fs.writeFileSync(path.join(dir, '.gitattributes'), attributes);
            git(dir, ['add', '.gitattributes']);
        }
        fs.writeFileSync(path.join(dir, file), text);
        git(dir, ['add', file]);
        expect(run(dir, [hook]).status).toBe(1);
        expect(run(dir, ['tools/secret-check.sh', 'tree'])).toMatchObject({
            status: 1,
            stdout: `${file}\n`,
        });
    });
});

describe('the token check over a push', ROOM, () => {
    /* base, then a key added and taken out again: the tree ends clean */
    function pushed() {
        const { dir } = scratchRepo();
        const base = commitFile(dir, 'a.ts', 'clean\n');
        commitFile(dir, 'b.ts', `const key = '${KEYS[1]?.[1] ?? ''}';\n`);
        const removed = commitFile(dir, 'b.ts', 'clean again\n');
        commitFile(dir, 'c.ts', 'more\n');
        return { dir, base, removed };
    }

    it('refuses a range whose commits add a key, even if a later one removes it', () => {
        const { dir, base, removed } = pushed();
        expect(run(dir, ['tools/secret-check.sh', 'tree']).status).toBe(0);
        const found = run(dir, ['tools/secret-check.sh', 'range', `${base}..HEAD`]);
        expect(found.status).toBe(1);
        expect(found.stderr).not.toContain(KEYS[1]?.[1] ?? '');
        expect(run(dir, ['tools/secret-check.sh', 'range', `${removed}..HEAD`]).status).toBe(0);
        expect(run(dir, ['tools/secret-check.sh', 'range', 'nosuchrev..HEAD']).status).toBe(2);
        expect(run(dir, ['tools/secret-check.sh', 'range']).status).toBe(2);
    });

    const ZERO = '0'.repeat(40);
    it.each([
        ['a push over the last one', 1, { PUSH_BEFORE: 'base' }],
        ['a push with nothing new since the key left', 0, { PUSH_BEFORE: 'removed' }],
        ['a new branch', 1, { PUSH_BEFORE: ZERO }],
        ['a force-push whose last push is gone', 1, { PUSH_BEFORE: 'f'.repeat(40) }],
        ['a pull request over its base', 1, { PR_BASE: 'base', PUSH_BEFORE: '' }],
        ['a pull request after the key left', 0, { PR_BASE: 'removed', PUSH_BEFORE: '' }],
    ])("CI's step for %s exits %i", (_name, status, env: Record<string, string>) => {
        const { dir, base, removed } = pushed();
        const sha = (v: string) => ({ base, removed })[v] ?? v;
        const vars = Object.fromEntries(Object.entries(env).map(([k, v]) => [k, sha(v)]));
        const result = run(dir, ['-e', '-c', ciTokenStep()], { PR_BASE: '', ...vars });
        expect(result.status).toBe(status);
    });
});
