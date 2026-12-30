import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMMIT_PATHS_ENV } from '../tools/check-and-commit.mjs';

/*
 * A file ported from another project carries a `/*! Derived from … *\/` header, and
 * THIRD_PARTY_NOTICES.md names it beside that project's licence, which ships with the release
 * (tools/package-release.mjs; .claude/rules/data-licensing.md). Ported from the plugin template's
 * plugin/notices.test.ts, whose check found three unnamed derived files in mabelguide-n64.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const DERIVED = /^\/\*! Derived from /m;

/** The derived files whose path the notices don't name. */
function unlistedDerivedFiles(
    files: ReadonlyArray<{ path: string; text: string }>,
    notices: string,
): string[] {
    return files
        .filter(f => DERIVED.test(f.text) && !notices.includes(`\`${f.path}\``))
        .map(f => f.path);
}

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer
 * repo (secret-check.test.ts: on 2026-12-14 a check run inside a commit's hook failed on them) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

/*
 * The code files to check: tracked, new and not ignored (a file is tracked only once it's
 * committed: testing.md, "Policy scans"), and the paths check-and-commit is committing
 * (mabelguide-gamecube, 2026-12-15: a new derived file went in unnamed). The plugin template's own
 * files are another repo's, with its own notices.
 */
function codeFiles(
    root: string,
    committing: string | undefined,
    env: NodeJS.ProcessEnv = process.env,
): string[] {
    const listed = execFileSync(
        'git',
        ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
        { cwd: root, encoding: 'utf8', env },
    ).split('\0');
    return [...new Set([...listed, ...(committing ?? '').split('\n')])].filter(
        f =>
            /\.(ts|tsx|mts|mjs|js)$/.test(f) &&
            !f.startsWith('packages/sdk/template/') &&
            fs.existsSync(path.join(root, f)),
    );
}

describe('third-party notices', () => {
    it('finds a derived file the notices leave out', () => {
        const files = [
            { path: 'packages/a.ts', text: '/*! Derived from x/y (MIT, 2020 X) */\nexport {};' },
            { path: 'packages/b.ts', text: '/*! Derived from x/z (CC0) */\nexport {};' },
            { path: 'packages/c.ts', text: '/* not derived */\nexport {};' },
        ];
        expect(unlistedDerivedFiles(files, '- `packages/a.ts`: the decoder')).toEqual([
            'packages/b.ts',
        ]);
    });

    it('checks the new files git does not ignore and those being committed, as well as the tracked ones', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-notices-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            for (const name of ['tracked.ts', 'new.ts', 'ignored.ts', 'committing.ts', 'new.md'])
                fs.writeFileSync(path.join(dir, name), '');
            fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.ts\ncommitting.ts\n');
            execFileSync('git', ['add', 'tracked.ts'], { cwd: dir, env: outsideGit });
            expect(codeFiles(dir, 'committing.ts\ngone.ts', outsideGit).sort()).toEqual([
                'committing.ts',
                'new.ts',
                'tracked.ts',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('names every tracked or new derived file', () => {
        const files = codeFiles(ROOT, process.env[COMMIT_PATHS_ENV]).map(f => ({
            path: f,
            text: fs.readFileSync(path.join(ROOT, f), 'utf8'),
        }));
        const notices = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
        expect(unlistedDerivedFiles(files, notices)).toEqual([]);
    });
});
