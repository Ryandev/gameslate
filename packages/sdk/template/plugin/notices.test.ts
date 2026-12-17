import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMMIT_PATHS_ENV } from '../tools/check-and-commit.mjs';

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

const CODE = /\.(ts|mts|mjs|js|c|h|rs|zig)$/;

/**
 * The code files to check: the tracked ones and those check-and-commit is committing
 * (`GAMESLATE_COMMIT_PATHS`, one per line), which may be new. Why: a new derived file went in
 * unnamed until the next commit's check (gameslate-gamecube, 2026-12-15).
 */
export function filesToCheck(
    lsFiles: string,
    committing: string | undefined,
    exists: (file: string) => boolean,
): string[] {
    const named = [...lsFiles.split('\n'), ...(committing ?? '').split('\n')];
    return [...new Set(named)].filter(f => CODE.test(f) && exists(f));
}

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer
 * repo (secret-check.test.ts: on 2026-12-14 a check run inside a commit's hook failed on them) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

/* tracked paths and new ones git doesn't ignore: a file is tracked only once it's committed, so the
 * core's `git ls-files` checks passed two commits CI then failed (2026-12-16) */
function listedFiles(root: string, env: NodeJS.ProcessEnv = process.env): string {
    return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
        cwd: root,
        encoding: 'utf8',
        env,
    })
        .split('\0')
        .join('\n');
}

describe('third-party notices', () => {
    it('checks the files being committed as well as the tracked ones', () => {
        const onDisk = new Set(['plugin/old.ts', 'plugin/new.ts', 'plugin/new.md']);
        expect(
            filesToCheck('plugin/old.ts\nplugin/gone.ts\n', 'plugin/new.ts\nplugin/new.md', f =>
                onDisk.has(f),
            ),
        ).toEqual(['plugin/old.ts', 'plugin/new.ts']);
        expect(filesToCheck('plugin/old.ts\n', undefined, f => onDisk.has(f))).toEqual([
            'plugin/old.ts',
        ]);
    });

    it('lists the new files git does not ignore, as well as the tracked ones', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-notices-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            for (const name of ['tracked.ts', 'new.ts', 'ignored.ts'])
                fs.writeFileSync(path.join(dir, name), '');
            fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.ts\n');
            execFileSync('git', ['add', 'tracked.ts'], { cwd: dir, env: outsideGit });
            expect(
                filesToCheck(listedFiles(dir, outsideGit), undefined, f =>
                    fs.existsSync(path.join(dir, f)),
                ).sort(),
            ).toEqual(['new.ts', 'tracked.ts']);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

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
        const tracked = filesToCheck(listedFiles(ROOT), process.env[COMMIT_PATHS_ENV], f =>
            fs.existsSync(path.join(ROOT, f)),
        );
        const files = tracked.map(f => ({
            path: f,
            text: fs.readFileSync(path.join(ROOT, f), 'utf8'),
        }));
        const notices = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
        expect(unlistedDerivedFiles(files, notices)).toEqual([]);
    });
});
