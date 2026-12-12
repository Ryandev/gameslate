import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * A file ported from another project carries a `/*! Derived from … *\/` header, and the repo's
 * THIRD_PARTY_NOTICES.md names it beside that project's licence, since a WebAssembly module
 * keeps no comments and the notices file is what ships with it (.claude/rules/data-licensing.md). Why: of
 * gameslate-n64's 70 derived files, three (CC0) weren't named in its notices (2026-12-12).
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const DERIVED = /^\/\*! Derived from /m;

/** The derived files whose path the notices don't name. */
export function unlistedDerivedFiles(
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
            { path: 'plugin/a.ts', text: '/*! Derived from x/y (MIT, 2020 X) */\nexport {};' },
            { path: 'plugin/b.ts', text: '/*! Derived from x/z (CC0) */\nexport {};' },
            { path: 'plugin/c.ts', text: '/* not derived */\nexport {};' },
        ];
        expect(unlistedDerivedFiles(files, '- `plugin/a.ts`: the decoder')).toEqual([
            'plugin/b.ts',
        ]);
    });

    it('names every tracked derived file', () => {
        const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
            .split('\n')
            .filter(f => /\.(ts|mts|mjs|js|c|h|rs|zig)$/.test(f));
        const files = tracked.map(f => ({
            path: f,
            text: fs.readFileSync(path.join(ROOT, f), 'utf8'),
        }));
        const notices = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
        expect(unlistedDerivedFiles(files, notices)).toEqual([]);
    });
});
