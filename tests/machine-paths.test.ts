import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findLocalEnv, sshTargetHost } from '../tools/local-env.mjs';

/*
 * Tracked code and config hold no one machine's paths: a user's home folder belongs in the
 * environment or the git-ignored `.env.local` (tools/local-env.mjs). Tests use `/home/user/`.
 * Docs (`docs/`, Markdown) are left to review.
 *
 * Both searches take the new files git doesn't ignore too (`--untracked`): a file is tracked only
 * once it's committed, so a search of tracked files alone passed the core's `c6cbe34`, whose new
 * tests named a home folder (2026-12-16), and CI failed it.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const HOME_DIR = String.raw`(/home/|/Users/|\\Users\\)(?!user\b)[a-z][a-z0-9_-]*`;
const homeDirs = new RegExp(HOME_DIR);

/** `file:line:text` for each tracked or new non-doc line naming a user's home folder. */
function homePathsIn(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
    try {
        return execFileSync(
            'git',
            [
                'grep',
                '--untracked',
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
            { cwd: root, encoding: 'utf8', env },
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

/** Tracked and new files (docs included) naming `host`, as `file:line`, without the matching text. */
function mentionsIn(root: string, host: string, env: NodeJS.ProcessEnv = process.env): string[] {
    try {
        return execFileSync(
            'git',
            ['grep', '--untracked', '-n', '-I', '-F', '-e', host, '--', '.'],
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

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer
 * repo (secret-check.test.ts: on 2026-12-14 a check run inside a commit's hook failed on them) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

describe.skipIf(pcTarget === undefined)("the gaming PC's address", () => {
    it('no tracked or new file names it', () => {
        if (pcTarget === undefined) return;
        expect(mentionsIn(ROOT, sshTargetHost(pcTarget))).toEqual([]);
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
    it('searches the new files git does not ignore, as well as the tracked ones', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-machine-paths-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            const line = "const rom = '/home/alice/x.z64'; // pc.example";
            for (const name of ['tracked.ts', 'new.ts', 'ignored.ts'])
                fs.writeFileSync(path.join(dir, name), `${line}\n`);
            fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.ts\n');
            execFileSync('git', ['add', 'tracked.ts'], { cwd: dir, env: outsideGit });
            expect(homePathsIn(dir, outsideGit).sort()).toEqual([
                `new.ts:1:${line}`,
                `tracked.ts:1:${line}`,
            ]);
            expect(mentionsIn(dir, 'pc.example', outsideGit).sort()).toEqual([
                'new.ts:1',
                'tracked.ts:1',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    it('no tracked or new code or config names a home folder', () => {
        expect(homePathsIn(ROOT)).toEqual([]);
    });
});
