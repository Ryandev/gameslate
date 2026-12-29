import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
    checkStaged,
    clearInstalled,
    endDemo,
    notBuiltHere,
    recordInstalled,
    unbuiltPins,
    writeDemoStamp,
} from '../tools/demo-stamp.mjs';
import { indexText } from '../tools/known-plugins-index.mjs';

const TOOL = path.resolve(__dirname, '..', 'tools', 'demo-stamp.mjs');
const HOOK = path.resolve(__dirname, '..', '.githooks', 'pre-commit');

/* git with none of the GIT_* a hook or a rebase sets, so the temporary repo is the one used */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);

const INDEX = 'packages/daemon/src/install/known-plugins.json';

const lockOf = (version: string) => ({
    plugins: [{ id: 'soh', repo: 'o/r', version, url: 'u', sha256: `sha-${version}` }],
});

/* A throwaway repository with a pinned lock; `build` records what a build installed. */
function repo(pinned: string) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-demo-stamp-'));
    const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
            cwd: dir,
            env: outsideGit,
        });
    git('init', '-q');
    fs.writeFileSync(path.join(dir, '.gitignore'), 'dist/\n.cache/\n');
    const writeLock = (version: string) =>
        fs.writeFileSync(
            path.join(dir, 'plugins.lock.json'),
            `${JSON.stringify(lockOf(version))}\n`,
        );
    const copies = path.join(dir, 'tests', 'fixtures', 'plugin-manifests');
    fs.mkdirSync(copies, { recursive: true });
    /* pin-plugin.mjs's copy of the pinned release's manifest */
    const writeCopy = (version: string) =>
        fs.writeFileSync(
            path.join(copies, 'soh.json'),
            `${JSON.stringify({ id: 'soh', version })}\n`,
        );
    /* what tools/known-plugins-index.mjs makes of the lock and the copy */
    const indexFile = path.join(dir, 'packages', 'daemon', 'src', 'install', 'known-plugins.json');
    fs.mkdirSync(path.dirname(indexFile), { recursive: true });
    const writeIndex = (version: string) =>
        fs.writeFileSync(
            indexFile,
            indexText(lockOf(version), () => ({ id: 'soh', version })),
        );
    writeLock(pinned);
    writeCopy(pinned);
    writeIndex(pinned);
    git('add', '-A');
    git('commit', '-qm', 'first');
    const build = (version: string, local: string[] = []) =>
        recordInstalled(dir, lockOf(version), local);
    const pin = (version: string) => {
        writeLock(version);
        writeCopy(version);
        writeIndex(version);
        git('add', 'plugins.lock.json', 'tests/fixtures/plugin-manifests/soh.json', INDEX);
    };
    const staged = () => checkStaged(dir, outsideGit);
    return { dir, git, pin, build, writeLock, writeCopy, writeIndex, staged };
}

describe('the demo stamp: pins are committed only once yarn ui:demo passed on them', () => {
    it('refuses a staged pin the demo never passed on, and takes one it did', () => {
        const { dir, pin, build, staged } = repo('0.8.6');
        build('0.8.6');
        expect(writeDemoStamp(dir)).toBeNull();
        expect(staged()).toBeNull();
        pin('0.8.7');
        expect(staged()).toMatch(
            /plugins.lock.json is staged, but yarn ui:demo has not passed on these pins: run `yarn build && yarn ui:demo` first/,
        );
        build('0.8.7');
        expect(writeDemoStamp(dir)).toBeNull();
        expect(staged()).toBeNull();
    });

    it('records nothing for a demo that ran on builds other than the pins', () => {
        const stale = repo('0.8.7');
        stale.build('0.8.6');
        expect(unbuiltPins(stale.dir)).toEqual(['soh 0.8.7 (not built from its release)']);
        expect(writeDemoStamp(stale.dir)).toBe(
            'the demo ran on plugins other than the pins: soh 0.8.7 (not built from its release)',
        );
        /* review fix: a local checkout carrying the released version passed as the pin */
        const local = repo('0.8.7');
        local.build('0.8.7', ['soh']);
        expect(writeDemoStamp(local.dir)).toMatch(/soh 0\.8\.7 \(a local build\)/);
        /* a build that stopped part-way recorded nothing */
        const partial = repo('0.8.7');
        partial.build('0.8.7');
        clearInstalled(partial.dir);
        expect(writeDemoStamp(partial.dir)).toMatch(/not built from its release/);
        partial.pin('0.8.8');
        expect(partial.staged()).toMatch(/yarn ui:demo has not passed on this checkout/);
    });

    it('checks what is staged, not what is on disk', () => {
        const { dir, pin, build, writeLock, staged } = repo('0.8.6');
        pin('0.8.7');
        /* the demo passes on 0.8.8 on disk while 0.8.7 is staged */
        writeLock('0.8.8');
        build('0.8.8');
        expect(writeDemoStamp(dir)).toBeNull();
        expect(staged()).toMatch(/has not passed on these pins/);
    });

    it('records the pins of a passing run over every game, not over some', () => {
        const { dir, build } = repo('0.8.6');
        build('0.8.6');
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const end = (onlyGames: string | undefined) =>
            endDemo({ root: dir, outDir: path.join(dir, '.harness'), failures: [], onlyGames });
        end('ship-of-harkinian');
        expect(log).toHaveBeenLastCalledWith(
            'Pins not recorded as demoed: GAMESLATE_DEMO_GAMES ran only ship-of-harkinian',
        );
        expect(fs.existsSync(path.join(dir, '.cache', 'demo-passed.json'))).toBe(false);
        end(undefined);
        expect(fs.existsSync(path.join(dir, '.cache', 'demo-passed.json'))).toBe(true);
        log.mockRestore();
    });

    /* 2026-12-18: 4ea88139 took another agent's uncommitted pins in the whole lock, not their
     * manifest copies, and CI failed on plugin-manifests.test.ts until 7287dc79 */
    it("refuses a staged pin whose manifest copy isn't staged with it, even demoed", () => {
        const { dir, git, writeLock, writeCopy, writeIndex, build, staged } = repo('0.8.6');
        writeLock('0.8.7');
        writeCopy('0.8.7');
        writeIndex('0.8.7');
        build('0.8.7');
        expect(writeDemoStamp(dir)).toBeNull();
        git('add', 'plugins.lock.json', INDEX);
        expect(staged()).toBe(
            "plugins.lock.json is staged with pins whose manifest copies aren't: soh 0.8.7 (its staged manifest copy is 0.8.6). Commit each pin with its tests/fixtures/plugin-manifests/<id>.json, and only your own pins",
        );
        git('add', 'tests/fixtures/plugin-manifests/soh.json');
        expect(staged()).toBeNull();
        git('rm', '-q', '--cached', 'tests/fixtures/plugin-manifests/soh.json');
        expect(staged()).toMatch(
            /soh 0\.8\.7 \(no tests\/fixtures\/plugin-manifests\/soh\.json staged\)/,
        );
    });

    /* review of #140: pin-plugin rewrites the index, release-plugins committed only the lock and the
     * copies, so the local check passed and CI's known-plugins test failed on every pin commit */
    it('refuses a staged pin without the index its pins make, even demoed with its copy', () => {
        const { dir, git, writeLock, writeCopy, writeIndex, build, staged } = repo('0.8.6');
        writeLock('0.8.7');
        writeCopy('0.8.7');
        build('0.8.7');
        expect(writeDemoStamp(dir)).toBeNull();
        git('add', 'plugins.lock.json', 'tests/fixtures/plugin-manifests/soh.json');
        expect(staged()).toMatch(
            /without the index its pins make: .*known-plugins\.json is not what/,
        );
        writeIndex('0.8.7');
        git('add', INDEX);
        expect(staged()).toBeNull();
        git('rm', '-q', '--cached', INDEX);
        expect(staged()).toMatch(/known-plugins\.json is not staged/);
    });

    it('reads the index the commit is made from: `git commit -- <lock>` leaves the copy out', () => {
        const { dir, git, writeLock, writeCopy, writeIndex, build } = repo('0.8.6');
        writeLock('0.8.7');
        writeCopy('0.8.7');
        writeIndex('0.8.7');
        build('0.8.7');
        expect(writeDemoStamp(dir)).toBeNull();
        /* both staged, as an agent pinning in the same checkout would leave them */
        git('add', '-A');
        fs.mkdirSync(path.join(dir, 'hooks'));
        fs.writeFileSync(
            path.join(dir, 'hooks', 'pre-commit'),
            `#!/bin/sh\nexec "${process.execPath}" "${TOOL}" check-staged\n`,
            { mode: 0o755 },
        );
        const commit = (...paths: string[]) =>
            spawnSync(
                'git',
                [
                    '-c',
                    'user.name=t',
                    '-c',
                    'user.email=t@t',
                    '-c',
                    'core.hooksPath=hooks',
                    'commit',
                    '-qm',
                    'pin',
                    '--',
                    ...paths,
                ],
                { cwd: dir, encoding: 'utf8', env: outsideGit },
            );
        const lockOnly = commit('plugins.lock.json');
        expect(lockOnly.status).toBe(1);
        expect(lockOnly.stderr).toMatch(/soh 0\.8\.7 \(its staged manifest copy is 0\.8\.6\)/);
        expect(
            commit('plugins.lock.json', 'tests/fixtures/plugin-manifests/soh.json', INDEX).status,
        ).toBe(0);
    });

    it('REMOTE-31: takes an undemoed pin on a pins branch, but not one without its manifest copy', () => {
        const { git, pin, writeLock, staged } = repo('0.8.6');
        pin('0.8.7');
        git('checkout', '-q', '-b', 'lead-pins-b86');
        expect(staged()).toBeNull();
        writeLock('0.8.8');
        git('add', 'plugins.lock.json');
        expect(staged()).toMatch(/whose manifest copies aren't: soh 0\.8\.8/);
        pin('0.8.8');
        git('checkout', '-q', '-b', 'fix-lead-pins-b86');
        expect(staged()).toMatch(/yarn ui:demo has not passed/);
    });

    it('REMOTE-31: a changed lock starts the Release rehearsal, and that runs the demo', () => {
        const root = path.resolve(__dirname, '..');
        const workflow = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8');
        expect(workflow).toMatch(
            /paths: &release-tooling\n(?: +(?:-|#) .*\n)* +- plugins\.lock\.json\n/,
        );
        expect(workflow).toMatch(
            /pull_request:\n +branches: \[main\]\n +paths: \*release-tooling\n/,
        );
        expect(workflow).toMatch(/run: yarn verify\n/);
        expect(fs.readFileSync(path.join(root, 'tools/verify.mjs'), 'utf8')).toMatch(/'ui:demo'/);
    });

    it("is the pre-commit hook's and release-plugins': each command exits 1 on an undemoed pin", () => {
        const { dir, pin } = repo('0.8.6');
        pin('0.8.7');
        const run = (command: string) =>
            spawnSync(process.execPath, [TOOL, command], {
                cwd: dir,
                encoding: 'utf8',
                env: outsideGit,
            });
        const hook = run('check-staged');
        expect(hook.status).toBe(1);
        expect(hook.stderr).toMatch(/^pre-commit: plugins.lock.json is staged/);
        const release = run('check-lock');
        expect(release.status).toBe(1);
        expect(release.stderr).toMatch(/^demo-stamp: yarn ui:demo has not passed/);
        expect(fs.readFileSync(HOOK, 'utf8')).toMatch(
            /\nnode tools\/demo-stamp\.mjs check-staged \|\| exit 1\n/,
        );
    });
});

describe('REMOTE-22: a merge of main brings in pins main already has checked', () => {
    const env = {
        ...outsideGit,
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@t',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@t',
    };
    /* a side branch that pinned 0.8.7, the first branch one commit on, and the side merged in;
     * `inMain`: origin/main is the side's tip (the side is main), else the first branch's tip */
    function merging(mainPins: string | null, inMain: boolean | null = true) {
        const r = repo('0.8.6');
        const run = (...args: string[]) => {
            try {
                return execFileSync('git', ['-C', r.dir, ...args], { env, encoding: 'utf8' });
            } catch (e) {
                return String(e);
            }
        };
        const home = run('rev-parse', '--abbrev-ref', 'HEAD').trim();
        run('checkout', '-q', '-b', 'side');
        r.pin('0.8.7');
        run('commit', '-qm', 'side pin');
        const sideTip = run('rev-parse', 'HEAD').trim();
        run('checkout', '-q', home);
        if (mainPins) {
            r.pin(mainPins);
            run('commit', '-qm', 'main pin');
        } else {
            fs.writeFileSync(path.join(r.dir, 'other.txt'), 'x\n');
            run('add', 'other.txt');
            run('commit', '-qm', 'main other');
        }
        if (inMain !== null)
            run(
                'update-ref',
                'refs/remotes/origin/main',
                inMain ? sideTip : run('rev-parse', 'HEAD').trim(),
            );
        run('merge', '--no-ff', '--no-commit', 'side');
        return { ...r, run };
    }
    const NOT_DEMOED = /plugins.lock.json is staged, but yarn ui:demo has not passed/;

    it('(a) passes a merge of main: the lock holds only pins origin/main has', () => {
        const m = merging(null);
        expect(fs.existsSync(path.join(m.dir, '.git', 'MERGE_HEAD'))).toBe(true);
        expect(m.run('diff', '--cached', '--name-only')).toContain('plugins.lock.json');
        expect(m.staged()).toBeNull();
    });

    it('(b) refuses a merged lock with a pin origin/main does not have', () => {
        const m = merging('0.8.8');
        m.writeLock('0.8.9');
        m.writeCopy('0.8.9');
        m.writeIndex('0.8.9');
        m.run('add', 'plugins.lock.json', 'tests/fixtures/plugin-manifests/soh.json', INDEX);
        expect(m.staged()).toMatch(NOT_DEMOED);
    });

    it('(c) refuses a changed lock outside a merge, as before', () => {
        const r = repo('0.8.6');
        r.pin('0.8.7');
        expect(fs.existsSync(path.join(r.dir, '.git', 'MERGE_HEAD'))).toBe(false);
        expect(r.staged()).toMatch(NOT_DEMOED);
    });

    it("(d) passes a merge whose lock is the first side's own, as before", () => {
        const m = merging(null);
        m.run('checkout', '-q', 'HEAD', '--', 'plugins.lock.json');
        expect(m.run('diff', '--cached', '--name-only')).not.toContain('plugins.lock.json');
        expect(m.staged()).toBeNull();
    });

    it('(e) refuses a merge of a branch that is not main: its pin is not in origin/main', () => {
        expect(merging(null, false).staged()).toMatch(NOT_DEMOED);
    });

    it('(f) refuses it all the same with no origin/main to ask', () => {
        expect(merging(null, null).staged()).toMatch(NOT_DEMOED);
    });

    it("(g) a merge of main that leaves the first side's manifest copy is refused, naming it", () => {
        const m = merging(null);
        m.run('checkout', '-q', 'HEAD', '--', 'tests/fixtures/plugin-manifests/soh.json');
        expect(m.staged()).toMatch(
            /manifest copies aren't: soh 0.8.7 \(its staged manifest copy is 0.8.6\)/,
        );
    });

    it("(h) a merge of main that leaves the first side's known-plugins index is refused, naming it", () => {
        const m = merging(null);
        m.run('checkout', '-q', 'HEAD', '--', INDEX);
        expect(m.staged()).toMatch(/staged without the index its pins make/);
    });
});

describe('a demo on a checkout that is not built (DEMO-73)', () => {
    const built = () => {
        const r = repo('1.0.0');
        const files = [
            'dist/gameslate-demo.mjs',
            'packages/web/dist/index.html',
            'dist/plugins/soh/manifest.json',
        ].map(file => path.join(r.dir, file));
        for (const file of files) {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, '{}');
        }
        r.build('1.0.0');
        return r;
    };

    it('DEMO-73: goes on when all is built, over a local build too', () => {
        const r = built();
        expect(notBuiltHere(r.dir)).toBeUndefined();
        r.build('1.0.0', ['soh']);
        expect(notBuiltHere(r.dir)).toBeUndefined();
    });

    it.each(['dist/gameslate-demo.mjs', 'packages/web/dist/index.html', 'dist/plugins/soh'])(
        'DEMO-73: says %s is missing, and to run yarn build',
        gone => {
            const r = built();
            fs.rmSync(path.join(r.dir, gone), { recursive: true });
            const why = notBuiltHere(r.dir);
            expect(why).toContain(gone);
            expect(why).toMatch(/run yarn build$/);
            /* the one plugin alone, for a demo on the PC */
            expect(notBuiltHere(r.dir, 'soh') === undefined).toBe(gone !== 'dist/plugins/soh');
        },
    );

    it('DEMO-73: says so of a pin taken since the last build', () => {
        const r = built();
        r.pin('1.1.0');
        expect(notBuiltHere(r.dir)).toBe(
            'not built here: dist/plugins/soh (1.1.0): run yarn build',
        );
    });
});
