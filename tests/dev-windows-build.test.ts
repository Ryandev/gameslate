import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import { TESTER_FILES } from '../tools/package-windows-tester.mjs';
import { devWindowsFrom } from '../tools/dev-windows.js';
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
            'deploy/windows/GameSlate.cmd',
            'tools/check-windows-launcher.mjs',
        ]) {
            expect(read(file), file).not.toContain('dev-windows');
        }
    });

    it('WINGAME-20: it is its own bundle, from tools/, started by hand', () => {
        expect(read('scripts/bundle-daemon.mjs')).toContain(
            "bundle('tools/dev-windows-main.ts', 'gameslate-dev-windows.mjs')",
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
        ]);
        expect(read('packages/daemon/src/cli/dev-windows.ts')).not.toMatch(/process\.argv/);
    });

    /* skipped where `yarn build` hasn't run; CI builds before it tests */
    it.skipIf(!fs.existsSync(path.join(root, 'dist/gameslate.mjs')))(
        'WINGAME-20: the built shipped bundle holds no developer flag and no developer banner',
        () => {
            const built = read('dist/gameslate.mjs');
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
                    checked: { source: 'x', date: '2026-12-26' },
                },
            ]),
        );
        const r = devWindowsFrom(['--programs', list, '--plugin', plugin()]);
        expect('error' in r && r.error).toMatch(/antiCheat: none/);
    });
});
