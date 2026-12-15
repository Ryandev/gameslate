import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMMIT_PATHS_ENV } from '../tools/check-and-commit.mjs';

/*
 * A file ported from another project carries a `/*! Derived from … *\/` header, and
 * THIRD_PARTY_NOTICES.md names it beside that project's licence, which ships with the release
 * (tools/package-release.mjs; .claude/rules/data-licensing.md). Ported from the plugin template's
 * plugin/notices.test.ts, whose check found three unnamed derived files in gameslate-n64.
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

    it('names every tracked derived file', () => {
        /* and the paths check-and-commit is committing, which may be new (gameslate-gamecube,
         * 2026-12-15: a new derived file went in unnamed); the plugin template's filesToCheck tests it */
        const listed = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' });
        const committing = process.env[COMMIT_PATHS_ENV] ?? '';
        const tracked = [...new Set(`${listed}\n${committing}`.split('\n'))]
            /* the plugin template's own files are another repo's, with its own notices */
            .filter(
                f => /\.(ts|tsx|mts|mjs|js)$/.test(f) && !f.startsWith('packages/sdk/template/'),
            );
        const files = tracked
            .filter(f => fs.existsSync(path.join(ROOT, f)))
            .map(f => ({ path: f, text: fs.readFileSync(path.join(ROOT, f), 'utf8') }));
        const notices = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
        expect(unlistedDerivedFiles(files, notices)).toEqual([]);
    });
});
