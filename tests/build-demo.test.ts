import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/*
 * The demo build's first step (DEMO-46): with no plugin build to copy it says what to do. The
 * script runs in a child, as `yarn build:demo` does, with the plugin folder an empty one.
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const SCRIPT = path.join(ROOT, 'tools/build-demo.mjs');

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
        expect(r.stderr).toContain(`${path.join(empty, 'assets.js')} is missing`);
        expect(r.stderr).toContain('GAMESLATE_DEMO_PLUGIN_DIR');
    }, 60_000);
});
