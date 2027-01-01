import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import { TESTER_FILES } from '../tools/package-windows-tester.mjs';
import { devWindowsFrom, enterDevWindows } from '../tools/dev-windows.js';
import { manifestOf } from '../packages/daemon/src/testing/consent.js';

/* The developer build for Windows PC games (WINGAME-20): in no package, and the shipped entry has
 * no way to take a list. */

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const sourcesIn = (dir: string): string[] =>
    fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourcesIn(rel);
        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [rel] : [];
    });

describe('WINGAME-20: the developer build is in no package', () => {
    it('WINGAME-20: no release package, tester zip, installer or launcher lists it', () => {
        expect(JSON.stringify([RELEASE_FILES, TESTER_FILES])).not.toContain('dev-windows');
        for (const file of [
            'deploy/linux/install-release.sh',
            'deploy/linux/verify-release.mjs',
            'deploy/windows/Mabel.cmd',
            'tools/check-windows-launcher.mjs',
        ]) {
            expect(read(file), file).not.toContain('dev-windows');
        }
    });

    it('WINGAME-20: it is its own bundle, from tools/, started by hand', () => {
        expect(read('scripts/bundle-daemon.mjs')).toContain(
            "bundle('tools/dev-windows-main.ts', 'mabel-dev-windows.mjs')",
        );
    });
});

describe('WINGAME-20: the shipped entry has no way to take a list', () => {
    it('WINGAME-20: the shipped entry gives the daemon nothing, and no package source reads the developer flags or tools/', () => {
        expect(read('packages/daemon/src/cli/main.ts')).toMatch(/runCli\(\)/);
        const offenders = ['packages/daemon/src', 'packages/sources/src', 'packages/sdk/src']
            .flatMap(sourcesIn)
            .filter(f => /--programs|--plugin\b|from '[./]*\/tools\//.test(read(f)));
        expect(offenders).toEqual([]);
    });

    it('WINGAME-20: only the developer entry makes the options, and nothing in the environment does', () => {
        const makers = sourcesIn('packages/daemon/src').filter(f =>
            /dev-windows\.js/.test(read(f)),
        );
        /* the shipped code imports only the type, the helpers and the paths: never a parser */
        expect(makers.sort()).toEqual([
            'packages/daemon/src/cli/cli.ts',
            'packages/daemon/src/cli/run-cli.ts',
            /* takes the developer's list through the `devLoad` helper, the load's one place for it
             * (it imports no parser: dev-windows.ts has none, and the next test says so) */
            'packages/daemon/src/cli/start-load.ts',
        ]);
        expect(read('packages/daemon/src/cli/dev-windows.ts')).not.toMatch(/process\.argv/);
    });

    /* skipped where `yarn build` hasn't run; CI builds before it tests */
    it.skipIf(!fs.existsSync(path.join(root, 'dist/mabel.mjs')))(
        'WINGAME-20: the built shipped bundle holds no developer flag and no developer banner',
        () => {
            const built = read('dist/mabel.mjs');
            expect(built).not.toContain('--programs');
            expect(built).not.toContain('DEVELOPER BUILD');
        },
    );
});

describe('WINGAME-20: the developer entry takes a list and one plugin folder', () => {
    let dir = '';
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-dev-win-'));
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    const plugin = () => {
        const folder = path.join(dir, 'soh');
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(
            path.join(folder, 'manifest.json'),
            JSON.stringify(
                manifestOf({ id: 'a', builds: [{ id: 'b'.repeat(32), name: 'soh.exe' }] }),
            ),
        );
        return folder;
    };

    it('WINGAME-20: it needs both, and refuses an option it does not have', () => {
        expect(devWindowsFrom([])).toHaveProperty('error');
        expect(devWindowsFrom(['--programs', 'x.json'])).toHaveProperty('error');
        expect(devWindowsFrom(['--lan', 'yes', '--programs', 'a', '--plugin', 'b'])).toHaveProperty(
            'error',
        );
        expect(
            devWindowsFrom(['--programs', 'a', '--programs', 'b', '--plugin', 'c']),
        ).toHaveProperty('error');
    });

    it('WINGAME-20: an empty list and a plugin folder start it, with its own settings folder and a banner', () => {
        const list = path.join(dir, 'list.json');
        fs.writeFileSync(list, '[]');
        const config = path.join(dir, 'config');
        const dev = devWindowsFrom(['--programs', list, '--plugin', plugin(), '--config', config]);
        if ('error' in dev) throw new Error(dev.error);
        expect(dev.configDir).toBe(config);
        expect(dev.pluginFolder).toBe(path.join(dir, 'soh'));
        expect(dev.known.map(k => k.id)).toEqual(['a']);
        expect(dev.banner).toMatch(/DEVELOPER BUILD/);
    });

    it('WINGAME-20: a list that is not a list, or holds an entry that is not sound, stops the start with the problem', () => {
        const list = path.join(dir, 'list.json');
        fs.writeFileSync(list, '{"not":"a list"}');
        expect(devWindowsFrom(['--programs', list, '--plugin', plugin()])).toHaveProperty('error');
        fs.writeFileSync(
            list,
            JSON.stringify([
                {
                    pluginId: 'a',
                    gameId: 'g',
                    exeName: 'soh.exe',
                    buildId: 'b'.repeat(32),
                    sha256: 'c'.repeat(64),
                    liveCodeSha256: 'd'.repeat(64),
                    antiCheat: 'present',
                    loadsSteamClient: false,
                    checked: { source: 'x', date: '2026-12-26' },
                },
            ]),
        );
        const r = devWindowsFrom(['--programs', list, '--plugin', plugin()]);
        expect('error' in r && r.error).toMatch(/antiCheat: none/);
    });
});

describe('WINGAME-20: how the entry starts', () => {
    let dir = '';
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-dev-entry-'));
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
    const calls = () => {
        const seen = { ran: [] as unknown[], failed: [] as string[] };
        return {
            seen,
            run: (dev?: unknown) => void seen.ran.push(dev),
            fail: (m: string) => void seen.failed.push(m),
        };
    };

    it('WINGAME-20: a worker thread (no command line of its own) runs as it is, and is never stopped by the flags check', () => {
        const c = calls();
        enterDevWindows([], false, c.run, c.fail);
        expect(c.seen).toEqual({ ran: [undefined], failed: [] });
    });

    it('WINGAME-20: the main thread without its flags says what is needed and runs nothing', () => {
        const c = calls();
        enterDevWindows([], true, c.run, c.fail);
        expect(c.seen.ran).toEqual([]);
        expect(c.seen.failed[0]).toMatch(/--programs and --plugin are both needed/);
    });

    it('WINGAME-20: the entry file hands its workers to the same path (isMainThread is passed)', () => {
        expect(read('tools/dev-windows-main.ts')).toMatch(
            /enterDevWindows\(\s*process\.argv\.slice\(2\),\s*isMainThread/,
        );
    });

    it('WINGAME-20: a list file that is missing or not JSON is said with why, not only as "not a list"', () => {
        const r = devWindowsFrom(['--programs', path.join(dir, 'nope.json'), '--plugin', 'x']);
        expect(r).toHaveProperty('error');
        const list = path.join(dir, 'bad.json');
        fs.writeFileSync(list, '{');
        const folder = path.join(dir, 'soh');
        fs.mkdirSync(folder);
        fs.writeFileSync(
            path.join(folder, 'manifest.json'),
            JSON.stringify(
                manifestOf({ id: 'a', builds: [{ id: 'b'.repeat(32), name: 'soh.exe' }] }),
            ),
        );
        const bad = devWindowsFrom(['--programs', list, '--plugin', folder]);
        expect('error' in bad && bad.error).toMatch(/can't be used: .*JSON/);
    });
});

describe('WINGAME-20: what a player can not set', () => {
    it('WINGAME-20: the core’s list is read from its file alone: no environment variable replaces it', () => {
        const code = read('packages/daemon/src/attach/windows-programs.ts');
        expect(code).not.toMatch(/process\.env|import\.meta\.env/);
    });

    it('WINGAME-20: the daemon’s start passes the developer build to networkOf, so it never lets other devices in', () => {
        expect(read('packages/daemon/src/cli/cli.ts')).toMatch(
            /networkOf\([^\n]*fixedOnByEnv\(process\.env\),\s*dev\s*\)/,
        );
    });
});
