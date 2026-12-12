import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findLocalEnv, sshTargetHost } from '../tools/local-env.mjs';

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
                /* this test and its copies name home folders to test the pattern: the core's, a
                 * plugin repo's, and the plugin template's (one file, kept identical) */
                ':(top,exclude)tests/machine-paths.test.ts',
                ':(top,exclude)plugin/machine-paths.test.ts',
                ':(top,exclude)packages/sdk/template/plugin/machine-paths.test.ts',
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

/*
 * The gaming PC's address belongs in `.env.local` (`GAMESLATE_PC`) too. Why: on 2026-12-05 its LAN
 * address was copied into two tests as example data. Runs where the address is known; elsewhere
 * there is no address to look for.
 */
const pcTarget = findLocalEnv('GAMESLATE_PC', process.env, path.join(ROOT, '.env.local'));

/** Tracked files (docs included) naming `host`, as `file:line`, without the matching text. */
function trackedMentions(host: string): string[] {
    try {
        return execFileSync('git', ['grep', '-n', '-I', '-F', '-e', host, '--', '.'], {
            cwd: ROOT,
            encoding: 'utf8',
        })
            .split('\n')
            .filter(Boolean)
            .map(line => line.split(':').slice(0, 2).join(':'));
    } catch (err) {
        /* git grep exits 1 when nothing matches: the passing case. */
        if (err instanceof Error && 'status' in err && err.status === 1) return [];
        throw err;
    }
}

describe.skipIf(pcTarget === undefined)("the gaming PC's address", () => {
    it('no tracked file names it', () => {
        if (pcTarget === undefined) return;
        expect(trackedMentions(sshTargetHost(pcTarget))).toEqual([]);
    });
});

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
