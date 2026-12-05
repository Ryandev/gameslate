import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { treeKey, unverifiedReason, writeStamp } from '../tools/verify-stamp.mjs';

/* A real, throwaway git repository with one committed file and an ignored folder. */
function repo(): { dir: string; git: (...args: string[]) => void } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-verify-repo-'));
    const git = (...args: string[]) => {
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir });
    };
    git('init', '-q');
    fs.writeFileSync(path.join(dir, '.gitignore'), 'dist/\n.cache/\n');
    fs.writeFileSync(path.join(dir, 'a.ts'), 'one');
    git('add', '-A');
    git('commit', '-qm', 'first');
    return { dir, git };
}

describe('the verify stamp (issue #10)', () => {
    it('keys the working tree by content: edits and new files count, commits and ignored files do not', () => {
        const { dir, git } = repo();
        const base = treeKey(dir);
        fs.writeFileSync(path.join(dir, 'new.ts'), 'x');
        const withNew = treeKey(dir);
        expect(withNew).not.toBe(base);
        fs.rmSync(path.join(dir, 'new.ts'));
        fs.writeFileSync(path.join(dir, 'a.ts'), 'two');
        const edited = treeKey(dir);
        expect(edited).not.toBe(base);
        git('commit', '-qam', 'second');
        expect(treeKey(dir)).toBe(edited);
        fs.mkdirSync(path.join(dir, 'dist'));
        fs.writeFileSync(path.join(dir, 'dist', 'bundle.js'), 'built');
        expect(treeKey(dir)).toBe(edited);
    });

    /* 2026-12-01: an edit that keeps the size and lands in the same clock tick as the last index
     * write is "racily clean": git rehashes it only because the entry's time isn't older than the
     * index file's. Copying the index gave the copy a new mtime, so git trusted the stale stat
     * and the stamp matched an edited tree (seen once under the full parallel test run). */
    it('sees a same-size edit made in the same tick as the last index write', () => {
        const { dir, git } = repo();
        const file = path.join(dir, 'a.ts');
        /* whole seconds, so the index records the time exactly (utimes can't carry nanoseconds) */
        const tick = Math.floor(Date.now() / 1000) - 60;
        fs.utimesSync(file, tick, tick);
        git('update-index', '--refresh');
        const base = treeKey(dir);
        fs.writeFileSync(file, 'two');
        fs.utimesSync(file, tick, tick);
        fs.utimesSync(path.join(dir, '.git', 'index'), tick, tick);
        expect(treeKey(dir)).not.toBe(base);
    });

    it('leaves the real index alone', () => {
        const { dir } = repo();
        fs.writeFileSync(path.join(dir, 'b.ts'), 'new');
        treeKey(dir);
        const staged = execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: dir });
        expect(staged.toString()).toBe('');
    });

    it('lets a deploy through only for the tree verify passed on', () => {
        const { dir } = repo();
        expect(unverifiedReason(dir, 'k1')).toMatch(/has not passed/);
        writeStamp(dir, 'k1');
        expect(unverifiedReason(dir, 'k1')).toBeNull();
        expect(unverifiedReason(dir, 'k2')).toMatch(/changed since/);
    });

    /* Review fix: what ships is the build, which git ignores; a stale or foreign build is refused. */
    it('refuses a deploy when the built bundles changed after verify', () => {
        const { dir } = repo();
        fs.mkdirSync(path.join(dir, 'dist'));
        fs.writeFileSync(path.join(dir, 'dist', 'gameslate.mjs'), 'built from this tree');
        const key = treeKey(dir);
        writeStamp(dir, key);
        expect(unverifiedReason(dir, key)).toBeNull();
        fs.writeFileSync(path.join(dir, 'dist', 'gameslate.mjs'), 'built from another tree');
        expect(unverifiedReason(dir, key)).toMatch(/build or the registry changed/);
    });
});
