import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/*
 * What `yarn verify` last passed on, so a deploy can refuse anything else (issue #10). The key is
 * the git tree id of the working tree as it is (tracked edits and untracked, non-ignored files
 * included), built in a throwaway index: the same content gives the same key whether or not it's
 * committed, and any edit after verify makes the stamp stale. What actually ships is covered too:
 * the built bundles (git ignores them) and the registry checkout beside the repo, so a build
 * from some other tree can't go out under this stamp.
 */

const STAMP = '.cache/verified.json';

export function treeKey(repoRoot) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-verify-index-'));
    const index = path.join(tmp, 'index');
    try {
        const gitDir = execFileSync('git', ['rev-parse', '--git-dir'], {
            cwd: repoRoot,
            encoding: 'utf8',
        }).trim();
        const realIndex = path.resolve(repoRoot, gitDir, 'index');
        /* starting from the real index only saves rehashing unchanged files. Keep its mtime: git
         * rehashes a "racily clean" entry (as new as the index file) only by that comparison, so a
         * fresh mtime would hide a same-size edit made in the tick of the last index write. */
        if (fs.existsSync(realIndex)) {
            fs.copyFileSync(realIndex, index);
            const { atime, mtime } = fs.statSync(realIndex);
            fs.utimesSync(index, atime, mtime);
        }
        const git = args =>
            execFileSync('git', args, {
                cwd: repoRoot,
                encoding: 'utf8',
                env: { ...process.env, GIT_INDEX_FILE: index },
            }).trim();
        git(['add', '-A']);
        return git(['write-tree']);
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

/* what deploy-chimeraos.mjs copies to the PC, besides the registry */
const SHIPPED_DIRS = ['dist', 'packages/web/dist'];

function filesUnder(dir) {
    if (!fs.existsSync(dir)) return [];
    return fs
        .readdirSync(dir, { withFileTypes: true, recursive: true })
        .filter(e => e.isFile())
        .map(e => path.join(e.parentPath, e.name))
        .sort();
}

/** A hash of the built bundles and the registry's tree: what the deploy copies. */
export function shippedKey(repoRoot) {
    const hash = createHash('sha256');
    for (const dir of SHIPPED_DIRS) {
        for (const file of filesUnder(path.join(repoRoot, dir))) {
            hash.update(`\0${path.relative(repoRoot, file)}\0`);
            hash.update(fs.readFileSync(file));
        }
    }
    const registry = path.resolve(repoRoot, '../gameslate-registry');
    hash.update(fs.existsSync(path.join(registry, '.git')) ? treeKey(registry) : 'no registry');
    return hash.digest('hex');
}

export function writeStamp(repoRoot, key) {
    const file = path.join(repoRoot, STAMP);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const stamp = { tree: key, shipped: shippedKey(repoRoot), at: new Date().toISOString() };
    fs.writeFileSync(file, `${JSON.stringify(stamp)}\n`);
}

/** Why this tree can't be deployed (never verified, or changed since), or null when it can. */
export function unverifiedReason(repoRoot, key) {
    const file = path.join(repoRoot, STAMP);
    if (!fs.existsSync(file)) return 'yarn verify has not passed on this checkout';
    const { tree, shipped } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (tree !== key) return 'the tree changed since yarn verify last passed';
    if (shipped !== shippedKey(repoRoot)) {
        return 'the build or the registry changed since yarn verify last passed';
    }
    return null;
}
