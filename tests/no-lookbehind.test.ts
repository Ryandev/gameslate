import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * BROWSER-09 (#1091): no file the browser reads holds a regular expression lookbehind, `(?<=` or
 * `(?<!`. Safari reads lookbehind only from 16.4, and a literal it can't read is a syntax error
 * for the whole file (a blank page), while the browser check lets in Safari 15.4 and up. No
 * polyfill adds syntax, and the build target can't lower it. A `new RegExp` string holding one
 * fails at run time instead, so strings count too.
 *
 * Scans the tracked files and the new ones git doesn't ignore (testing.md, "Policy scans").
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const LOOKBEHIND = String.raw`\(\?<[=!]`;
/* what the browser loads: the web app and the sdk files it imports; not tests, not the sdk's Node host */
const REACH = [
    'packages/web/src',
    'packages/web/public',
    'packages/sdk/src',
    ':(exclude,glob)**/*.test.*',
    ':(exclude)packages/sdk/src/host',
    ':(exclude)packages/sdk/src/plugin',
    ':(exclude,glob)**/testing/**',
];

/** `file:line` for each line in the browser's reach that holds a lookbehind. */
function lookbehindsIn(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
    try {
        return execFileSync(
            'git',
            ['grep', '--untracked', '-n', '-I', '-P', LOOKBEHIND, '--', ...REACH],
            { cwd: root, encoding: 'utf8', env },
        )
            .split('\n')
            .filter(Boolean)
            .map(line => line.split(':').slice(0, 2).join(':'));
    } catch (err) {
        /* git grep exits 1 when nothing matches: the passing case. */
        if (err instanceof Error && 'status' in err && err.status === 1) return [];
        throw err;
    }
}

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets (machine-paths.test.ts) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

describe('BROWSER-09: no lookbehind in what the browser reads', () => {
    it('finds a lookbehind in a new file, in a string too, and spares tests, the host and lookahead', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-lookbehind-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            const files: Record<string, string> = {
                'packages/web/src/tracked.ts': 'export const a = /(?<=x)y/;',
                'packages/web/src/new.ts': 'export const b = new RegExp(`(?<![a-z])y`);',
                'packages/sdk/src/new.ts': 'export const c = /(?<!x)y/;',
                'packages/web/public/new.js': 'var d = /(?<=x)y/;',
                'packages/web/src/ok.ts': 'export const e = /(?<name>x)(?=y)(?!z)/;',
                'packages/web/src/a.test.ts': 'export const f = /(?<=x)y/;',
                'packages/sdk/src/host/node.ts': 'export const g = /(?<=x)y/;',
                'tools/node.mjs': 'export const h = /(?<=x)y/;',
            };
            for (const [name, text] of Object.entries(files)) {
                fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
                fs.writeFileSync(path.join(dir, name), `${text}\n`);
            }
            execFileSync('git', ['add', 'packages/web/src/tracked.ts'], {
                cwd: dir,
                env: outsideGit,
            });
            expect(lookbehindsIn(dir, outsideGit).sort()).toEqual([
                'packages/sdk/src/new.ts:1',
                'packages/web/public/new.js:1',
                'packages/web/src/new.ts:1',
                'packages/web/src/tracked.ts:1',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    it('no file in the web build or the sdk it imports holds one', () => {
        expect(lookbehindsIn(ROOT)).toEqual([]);
    });
});
