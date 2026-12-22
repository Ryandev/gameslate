import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { assertPluginBuilt } from '../tools/build-demo-preflight.mjs';

/*
 * The demo build's first step (DEMO-46): with no plugin build to copy it says what to do. The
 * script runs in a child, as `yarn build:demo` does, with the plugin folder an empty one.
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const SCRIPT = path.join(ROOT, 'tools/build-demo.mjs');
const PREFLIGHT = path.join(ROOT, 'tools/build-demo-preflight.mjs');

const dirs: string[] = [];
afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('tools/build-demo.mjs guard', () => {
    it('DEMO-46: a plugin folder without assets.js is named, not an ENOENT', () => {
        const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-build-demo-'));
        dirs.push(empty);
        const r = spawnSync(process.execPath, [SCRIPT], {
            cwd: ROOT,
            encoding: 'utf8',
            env: { ...process.env, GAMESLATE_DEMO_PLUGIN_DIR: empty },
            timeout: 60_000,
        });
        expect(r.status).not.toBe(0);
        expect(r.stderr).not.toContain('ENOENT');
        expect(r.stderr).toContain(
            `Error: ${path.join(empty, 'assets.js')} is missing: GAMESLATE_DEMO_PLUGIN_DIR names a folder without the plugin's build\n`,
        );
    }, 60_000);

    it('DEMO-46: the preflight stops with the same message, before anything is built', () => {
        const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-build-demo-'));
        dirs.push(empty);
        const r = spawnSync(process.execPath, [PREFLIGHT], {
            cwd: ROOT,
            encoding: 'utf8',
            env: { ...process.env, GAMESLATE_DEMO_PLUGIN_DIR: empty },
            timeout: 60_000,
        });
        expect(r.status).not.toBe(0);
        expect(r.stderr).toContain(
            `Error: ${path.join(empty, 'assets.js')} is missing: GAMESLATE_DEMO_PLUGIN_DIR names a folder without the plugin's build\n`,
        );
    }, 60_000);

    it.each([path.join(os.tmpdir(), 'gs-root'), '/srv/gs-root', '/x/y/z/gs-root'])(
        'DEMO-46: the message shows the named folder as given, wherever the checkout (%s) is',
        root => {
            const named = path.join(os.tmpdir(), 'gs-named-plugin');
            expect(() =>
                assertPluginBuilt(root, named, { GAMESLATE_DEMO_PLUGIN_DIR: named }),
            ).toThrow(
                new Error(
                    `${path.join(named, 'assets.js')} is missing: GAMESLATE_DEMO_PLUGIN_DIR names a folder without the plugin's build`,
                ),
            );
        },
    );

    it('DEMO-46: without the env var the message is relative to the root and says to build', () => {
        const root = path.join(os.tmpdir(), 'gs-root');
        expect(() => assertPluginBuilt(root, path.join(root, 'dist/plugins/p'), {})).toThrow(
            new Error('dist/plugins/p/assets.js is missing: run yarn build first'),
        );
    });

    it("DEMO-46: the build:demo script's first step is the preflight, ahead of the web build that empties dist-demo", () => {
        const pkg: unknown = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
        const scripts = (pkg as { scripts: Record<string, string> }).scripts;
        const steps = (scripts['build:demo'] ?? '').split('&&').map(s => s.trim());
        expect(steps[0]).toBe('node tools/build-demo-preflight.mjs');
    });
});
