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

/* a scratch repo with the check, and the repo's own hook cut off after its token check */
function scratchRepo(): { dir: string; hook: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-secrets-'));
    execFileSync('git', ['init', '-q'], { cwd: dir });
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

function run(dir: string, args: string[]) {
    const r = spawnSync('sh', args, { cwd: dir, encoding: 'utf8' });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr.trim() };
}

describe('the token check', () => {
    const { dir, hook } = scratchRepo();
    const staged = (text: string) => {
        fs.writeFileSync(path.join(dir, 'notes.ts'), `${text}\n`);
        execFileSync('git', ['add', 'notes.ts'], { cwd: dir });
        try {
            return { hook: run(dir, [hook]), tree: run(dir, ['tools/secret-check.sh', 'tree']) };
        } finally {
            execFileSync('git', ['rm', '-q', '--cached', 'notes.ts'], { cwd: dir });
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

    it('finds nothing in this repo, and CI runs it over the tree', () => {
        expect(run(ROOT, ['tools/secret-check.sh', 'tree']).status).toBe(0);
        const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
        expect(ci).toContain('sh tools/secret-check.sh tree');
    });
});
