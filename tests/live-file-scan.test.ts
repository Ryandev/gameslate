import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * GAMECODE-02: the file that runs a game is asked of `liveFileFor`, never read off a manifest's
 * `code`, so a check of reviewed or pinned code can't go on looking at a file nobody runs once a
 * plugin has a file for each game. Scans the tracked files and the new ones git doesn't ignore
 * (`testing.md`, "Policy scans"). Test files are left out: they build manifests as fixtures and
 * check nothing by reading `code`.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
/* a read of `code` off something named for a manifest (`manifest.code`, `entry.manifest.code`,
 * `manifest?.code`); `e.code` and a schema's `code:` key are not */
const MANIFEST_CODE_READ = /\bmanifest\??\.code\b/;
const SCANNED = /\.(ts|tsx|mjs|js)$/;
const IGNORED = /(^|\/)node_modules\/|\.test\.(ts|tsx)$|\.d\.(ts|mts)$/;

/* The one place that may read it, and the one that loads the whole plugin's single file, with why. */
const ALLOWED: Record<string, string> = {
    'packages/sdk/src/plugin-package/live-file.ts': 'the function itself',
    'packages/sdk/src/host/inspect.ts':
        'loads and hashes the one file the whole plugin runs, for no one game: it asks nothing about a game',
};

function withoutGitEnv(): NodeJS.ProcessEnv {
    return Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
}

/** `file:line` of each read of a manifest's `code` outside the allowed files. */
export function manifestCodeReads(
    root: string,
    allowed: Record<string, string> = ALLOWED,
): string[] {
    const files = execFileSync(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
        { cwd: root, encoding: 'utf8', env: withoutGitEnv() },
    )
        .split('\0')
        .filter(f => f !== '' && SCANNED.test(f) && !IGNORED.test(f) && !(f in allowed));
    const found: string[] = [];
    for (const f of files) {
        const full = path.join(root, f);
        if (!fs.existsSync(full)) continue; /* listed, then deleted in the tree */
        fs.readFileSync(full, 'utf8')
            .split('\n')
            .forEach((line, i) => {
                if (MANIFEST_CODE_READ.test(line)) found.push(`${f}:${i + 1}`);
            });
    }
    return found;
}

describe("GAMECODE-02: nothing reads a manifest's `code` but liveFileFor", () => {
    it('GAMECODE-02: no tracked or new file reads it', () => {
        expect(manifestCodeReads(ROOT)).toEqual([]);
    });

    it('GAMECODE-02: every allowed file still exists and says why', () => {
        for (const [f, why] of Object.entries(ALLOWED)) {
            expect(fs.existsSync(path.join(ROOT, f)), f).toBe(true);
            expect(why.length).toBeGreaterThan(10);
        }
    });

    it('GAMECODE-02: the scan finds a new file that reads it, and leaves e.code and a schema key alone', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-file-scan-'));
        try {
            const git = (...args: string[]) =>
                execFileSync('git', ['-C', dir, ...args], { env: withoutGitEnv() });
            git('init', '-q');
            expect(path.resolve(git('rev-parse', '--show-toplevel').toString().trim())).toBe(
                fs.realpathSync(dir),
            );
            fs.writeFileSync(
                path.join(dir, 'fine.ts'),
                'const a = e.code; const s = { code: 1 };\n',
            );
            expect(manifestCodeReads(dir, {})).toEqual([]);
            fs.writeFileSync(
                path.join(dir, 'bad.ts'),
                'const x = 1;\nconst y = entry.manifest.code.sha256;\n',
            );
            fs.writeFileSync(path.join(dir, 'bad.test.ts'), 'const y = manifest.code;\n');
            expect(manifestCodeReads(dir, {})).toEqual(['bad.ts:2']);
            expect(manifestCodeReads(dir, { 'bad.ts': 'allowed for the test' })).toEqual([]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
