import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Tracked code and config hold no one machine's paths: a user's home folder belongs in the
 * environment or the git-ignored `.env.local` (tools/local-env.mjs). Tests use `/home/user/`.
 * Docs (`docs/`, Markdown) are left to review.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const HOME_DIR = String.raw`(/home/|/Users/|\\Users\\)(?!user\b)[a-z][a-z0-9_-]*`;
const homeDirs = new RegExp(HOME_DIR);

/** `file:line:text` for each tracked non-doc line naming a user's home folder. */
function trackedHomePaths(): string[] {
    try {
        return execFileSync(
            'git',
            [
                'grep',
                '-n',
                '-I',
                '-P',
                HOME_DIR,
                '--',
                '.',
                ':!docs',
                ':!*.md',
                ':!tests/machine-paths.test.ts',
            ],
            { cwd: ROOT, encoding: 'utf8' },
        )
            .split('\n')
            .filter(Boolean);
    } catch (err) {
        /* git grep exits 1 when nothing matches: the passing case. */
        if (err instanceof Error && 'status' in err && err.status === 1) return [];
        throw err;
    }
}

describe('machine paths', () => {
    it('the pattern catches a home folder and spares the neutral one', () => {
        expect(homeDirs.test('/home/gamer/.local/share')).toBe(true);
        expect(homeDirs.test('/mnt/c/Users/someone/AppData')).toBe(true);
        expect(homeDirs.test('C:\\Users\\someone\\AppData')).toBe(true);
        expect(homeDirs.test('/home/user/ROMS/x.z64')).toBe(false);
        expect(homeDirs.test('/mnt/c/Users/user/AppData')).toBe(false);
    });
    it('no tracked code or config names a home folder', () => {
        expect(trackedHomePaths()).toEqual([]);
    });
});
