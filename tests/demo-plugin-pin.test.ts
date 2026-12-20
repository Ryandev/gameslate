import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/*
 * tools/demo-plugin/pin.sh (DEMO-42): PINNED is written in one step from COMMIT, the four files'
 * hashes and the source archive's, so a bump of the demo plugin is a script run and a diff to read.
 */

const PLUGIN = path.resolve(import.meta.dirname, '../tools/demo-plugin');
const FILES = ['assets.js', 'live.js', 'THIRD_PARTY_LICENSES.txt', 'THIRD_PARTY_NOTICES.md'];
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');

const dirs: string[] = [];
afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugin-pin-'));
    dirs.push(d);
    return d;
};
const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd,
        encoding: 'utf8',
    }).trim();

/** a repository with two commits on main; pin.sh runs for `commit` */
function pin(which: 'first' | 'second') {
    const repo = tmp();
    git(repo, 'init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(repo, 'f'), 'one');
    git(repo, 'add', 'f');
    git(repo, 'commit', '-q', '-m', 'one');
    const first = git(repo, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(repo, 'f'), 'two');
    git(repo, 'commit', '-q', '-am', 'two');
    const second = git(repo, 'rev-parse', 'HEAD');
    const commit = which === 'first' ? first : second;
    const commitFile = path.join(tmp(), 'COMMIT');
    fs.writeFileSync(commitFile, `${commit}\n`);
    const pinned = path.join(tmp(), 'PINNED');
    const build = `mkdir -p dist/idtech1 && ${FILES.map(f => `printf %s 'content of ${f}' > dist/idtech1/${f}`).join(' && ')}`;
    const r = spawnSync(path.join(PLUGIN, 'pin.sh'), [tmp()], {
        encoding: 'utf8',
        env: {
            ...process.env,
            GAMESLATE_PLUGIN_REPO: repo,
            GAMESLATE_PLUGIN_COMMIT: commitFile,
            GAMESLATE_PLUGIN_BUILD: build,
            GAMESLATE_PLUGIN_PINNED: pinned,
        },
    });
    const tar = execFileSync('git', ['archive', '--format=tar', commit], { cwd: repo });
    return { r, pinned, tarSha: sha(tar) };
}

describe('pinning the demo plugin', () => {
    it('DEMO-42: one run writes the four files hashes and the source archive hash from COMMIT', () => {
        const { r, pinned, tarSha } = pin('second');
        expect(r.status, r.stderr).toBe(0);
        expect(fs.readFileSync(pinned, 'utf8')).toBe(
            [
                ...FILES.map(
                    f => `${f.toLowerCase().replace('.', '_')}_sha256=${sha(`content of ${f}`)}`,
                ),
                `source_tar_sha256=${tarSha}`,
            ].join('\n') + '\n',
        );
    });

    it('DEMO-42: the source archive hash follows the commit', () => {
        const a = pin('first');
        const b = pin('second');
        expect(a.tarSha).not.toBe(b.tarSha);
        expect(fs.readFileSync(a.pinned, 'utf8')).toContain(`source_tar_sha256=${a.tarSha}`);
        expect(fs.readFileSync(b.pinned, 'utf8')).toContain(`source_tar_sha256=${b.tarSha}`);
    });

    it('DEMO-42: a build that leaves a file out writes no PINNED', () => {
        const repo = tmp();
        git(repo, 'init', '-q', '-b', 'main');
        fs.writeFileSync(path.join(repo, 'f'), 'x');
        git(repo, 'add', 'f');
        git(repo, 'commit', '-q', '-m', 'x');
        const commitFile = path.join(tmp(), 'COMMIT');
        fs.writeFileSync(commitFile, `${git(repo, 'rev-parse', 'HEAD')}\n`);
        const pinned = path.join(tmp(), 'PINNED');
        const r = spawnSync(path.join(PLUGIN, 'pin.sh'), [tmp()], {
            encoding: 'utf8',
            env: {
                ...process.env,
                GAMESLATE_PLUGIN_REPO: repo,
                GAMESLATE_PLUGIN_COMMIT: commitFile,
                GAMESLATE_PLUGIN_BUILD:
                    'mkdir -p dist/idtech1 && printf x > dist/idtech1/assets.js',
                GAMESLATE_PLUGIN_PINNED: pinned,
            },
        });
        expect(r.status).not.toBe(0);
        expect(fs.existsSync(pinned)).toBe(false);
    });
});
