import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/*
 * The plugin that reads the engine on the demo page (tools/demo-plugin/, DEMO-22, DEMO-23): built
 * from a commit that is on its repository's main, and only four files pass on, each the pinned
 * bytes. The scripts run here against a throwaway repository, so each rule is seen to fail.
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN = path.join(ROOT, 'tools/demo-plugin');
const FILES = ['assets.js', 'live.js', 'THIRD_PARTY_LICENSES.txt', 'THIRD_PARTY_NOTICES.md'];
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

const dirs: string[] = [];
afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugin-build-'));
    dirs.push(d);
    return d;
};
const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd,
        encoding: 'utf8',
    }).trim();

/* a repository with a commit on main and a commit on a side branch only */
function fixture() {
    const repo = tmp();
    git(repo, 'init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(repo, 'f'), 'a');
    git(repo, 'add', 'f');
    git(repo, 'commit', '-q', '-m', 'a');
    const onMain = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'checkout', '-q', '-b', 'side');
    fs.writeFileSync(path.join(repo, 'f'), 'b');
    git(repo, 'commit', '-q', '-am', 'b');
    const offMain = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'checkout', '-q', 'main');
    return { repo, onMain, offMain };
}

const CONTENT = Object.fromEntries(FILES.map(f => [f, `content of ${f}`]));
/* the sha256 of the tar `git archive` makes of a commit: what PINNED holds for the source tarball */
const tarSha = (repo: string, commit: string) =>
    createHash('sha256')
        .update(execFileSync('git', ['archive', '--format=tar', commit], { cwd: repo }))
        .digest('hex');
const pinnedFile = (content: Record<string, string>, tar: string) => {
    const file = path.join(tmp(), 'PINNED');
    fs.writeFileSync(
        file,
        [
            ...FILES.map(
                f => `${f.toLowerCase().replace('.', '_')}_sha256=${sha(content[f] ?? '')}`,
            ),
            `source_tar_sha256=${tar}`,
        ].join('\n'),
    );
    return file;
};
/* the build command: writes the four files where the real build does */
const build = (content: Record<string, string>) =>
    `mkdir -p dist/idtech1 && ${FILES.map(f => `printf %s '${content[f]}' > dist/idtech1/${f}`).join(' && ')}`;

function run(
    commit: string,
    repo: string,
    content = CONTENT,
    pinned = pinnedFile(CONTENT, tarSha(repo, commit)),
) {
    const work = tmp();
    const out = tmp();
    const commitFile = path.join(tmp(), 'COMMIT');
    fs.writeFileSync(commitFile, `${commit}\n`);
    const r = spawnSync(path.join(PLUGIN, 'build.sh'), [work, out], {
        encoding: 'utf8',
        env: {
            ...process.env,
            GAMESLATE_PLUGIN_REPO: repo,
            GAMESLATE_PLUGIN_COMMIT: commitFile,
            GAMESLATE_PLUGIN_BUILD: build(content),
            GAMESLATE_PLUGIN_PINNED: pinned,
        },
    });
    return { ...r, out };
}

describe('the plugin build', () => {
    it('DEMO-23: a commit on the plugin repository main, built to the pinned bytes, passes its four files on', () => {
        const { repo, onMain } = fixture();
        const r = run(onMain, repo);
        expect(r.status).toBe(0);
        expect(fs.readdirSync(path.join(r.out, 'idtech1')).sort()).toEqual(
            [...FILES, `idtech1-plugin-source-${onMain}.tar.gz`].sort(),
        );
    });

    it('DEMO-22: a source tarball that is not the pinned one is refused', () => {
        const { repo, onMain } = fixture();
        const r = run(onMain, repo, CONTENT, pinnedFile(CONTENT, sha('some other source')));
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/source tar is [0-9a-f]{64}; PINNED has/);
    });

    it('DEMO-22: a PINNED with no source tarball hash is refused', () => {
        const { repo, onMain } = fixture();
        const pinned = pinnedFile(CONTENT, sha('x'));
        fs.writeFileSync(
            pinned,
            fs.readFileSync(pinned, 'utf8').replace(/\nsource_tar_sha256=.*/, ''),
        );
        const r = run(onMain, repo, CONTENT, pinned);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/has no source_tar_sha256/);
    });

    it('DEMO-23: a commit that is not on main (a branch, or a fork reached through the parent) is refused', () => {
        const { repo, offMain } = fixture();
        const r = run(offMain, repo);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/is not on the main branch/);
    });

    it('DEMO-23: a build that is not the pinned bytes is refused', () => {
        const { repo, onMain } = fixture();
        const r = run(onMain, repo, { ...CONTENT, 'live.js': 'tampered' });
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/live\.js is [0-9a-f]{64}; PINNED has/);
    });

    it('DEMO-23: a commit that is not a full sha is refused', () => {
        const { repo } = fixture();
        const r = run('abc123', repo, CONTENT, pinnedFile(CONTENT, sha('unused')));
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/not a full sha/);
    });

    it('DEMO-22: the real pins name all four files and the source tar by full sha256', () => {
        const pinned = fs.readFileSync(path.join(PLUGIN, 'PINNED'), 'utf8');
        expect(pinned).toMatch(/^source_tar_sha256=[0-9a-f]{64}$/m);
        for (const f of FILES) {
            expect(pinned).toMatch(
                new RegExp(`^${f.toLowerCase().replace('.', '_')}_sha256=[0-9a-f]{64}$`, 'm'),
            );
        }
    });

    it('DEMO-22: the verifier refuses a missing file', () => {
        const dir = tmp();
        const r = spawnSync(path.join(PLUGIN, 'verify-plugin.sh'), [dir], { encoding: 'utf8' });
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/is missing/);
    });
});
