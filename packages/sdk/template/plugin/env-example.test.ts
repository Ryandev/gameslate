import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';

/*
 * Every machine setting the repo's code reads is listed in `.env.local.example`, so the next
 * person (or agent) can set it up from that file alone. Why: gameslate-n64's tests read about 40
 * variables (BK_ROM, CVLOD_SNAPSHOTS, D64_LUMPS…) while its README named 8, and it had no example
 * file (2026-12-12).
 */
const ROOT = path.resolve(import.meta.dirname, '..');
/* read by name, never set on a machine */
const NOT_MACHINE_SETTINGS = new Set([
    'PATH',
    'HOME',
    'CI',
    /* tools/check-and-commit.mjs sets it for the pre-commit hook it starts */
    'GAMESLATE_CHECKED_TREE',
    /* a git hook's own variable: remote-check.test.ts compares it to tell the throwaway index the
     * tools under test set from the one a hook hands in */
    'GIT_INDEX_FILE',
]);
const READS = [
    /\bprocess\.env\.([A-Z][A-Z0-9_]*)/g,
    /\bprocess\.env\[\s*['"`]([A-Z][A-Z0-9_]*)['"`]\s*\]/g,
    /\b(?:find|require)LocalEnv\(\s*['"`]([A-Z][A-Z0-9_]*)['"`]/g,
];
/* `const { DEMO_ROM } = process.env` reads names this scan can't list one by one */
const DESTRUCTURED = /\}\s*=\s*process\.env\b/;

/** The variables a file's code reads by name; throws on a read it can't see the names of. */
export function envReads(text: string, file = 'the code'): string[] {
    if (DESTRUCTURED.test(text))
        throw new Error(`${file} destructures process.env: read each variable as process.env.NAME`);
    return READS.flatMap(re => [...text.matchAll(re)].flatMap(m => (m[1] ? [m[1]] : [])));
}

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer
 * repo (secret-check.test.ts: on 2026-12-14 a check run inside a commit's hook failed on them) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

/* tracked code and new code git doesn't ignore: a file is tracked only once it's committed, so the
 * core's `git ls-files` checks passed two commits CI then failed (2026-12-16) */
function codeFiles(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
    return (
        execFileSync(
            'git',
            ['ls-files', '-z', '--cached', '--others', '--exclude-standard', 'plugin', 'tools'],
            { cwd: root, encoding: 'utf8', env },
        )
            .split('\0')
            .filter(f => /\.(ts|mts|mjs|js)$/.test(f) && !f.endsWith('.d.mts'))
            .filter(f => fs.existsSync(path.join(root, f)))
            /* this file's own examples aren't reads */
            .filter(f => f !== 'plugin/env-example.test.ts')
    );
}

describe('.env.local.example', () => {
    it('reads names the ways the code does', () => {
        const code = [
            "describe.runIf(process.env.DEMO_ROM)('x', () => {});",
            "const dir = process.env['DEMO_SNAPSHOTS'];",
            'const out = process.env["DEMO_OUT"];',
            "requireLocalEnv('DEMO_DECOMP', 'the decomp');",
            'findLocalEnv("DEMO_PORT");',
            'process.env[name];',
        ].join('\n');
        expect(envReads(code)).toEqual([
            'DEMO_ROM',
            'DEMO_SNAPSHOTS',
            'DEMO_OUT',
            'DEMO_DECOMP',
            'DEMO_PORT',
        ]);
    });

    it('refuses a destructured read, whose names it would miss', () => {
        expect(() => envReads('const { DEMO_ROM } = process.env;', 'plugin/x.test.ts')).toThrow(
            'plugin/x.test.ts destructures process.env',
        );
    });

    it('reads the new code git does not ignore, as well as the tracked code', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-env-example-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            fs.mkdirSync(path.join(dir, 'plugin'));
            for (const name of ['tracked.ts', 'new.ts', 'ignored.ts'])
                fs.writeFileSync(path.join(dir, 'plugin', name), '');
            fs.writeFileSync(path.join(dir, '.gitignore'), 'plugin/ignored.ts\n');
            execFileSync('git', ['add', 'plugin/tracked.ts'], { cwd: dir, env: outsideGit });
            expect(codeFiles(dir, outsideGit).sort()).toEqual([
                'plugin/new.ts',
                'plugin/tracked.ts',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('lists every variable the tracked or new code reads', () => {
        const listed = parseEnv(fs.readFileSync(path.join(ROOT, '.env.local.example'), 'utf8'));
        const unlisted = codeFiles(ROOT).flatMap(file =>
            envReads(fs.readFileSync(path.join(ROOT, file), 'utf8'), file)
                .filter(name => !NOT_MACHINE_SETTINGS.has(name) && !(name in listed))
                .map(name => `${file}: ${name}`),
        );
        expect(unlisted).toEqual([]);
    });
});
