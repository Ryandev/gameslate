import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASE, installLatest, LATEST, root, setup, versionOn } from '../testing/install-harness.js';
import { makeRelease } from '../testing/plugin-release.js';
import { saved } from '../testing/settle-rig.js';
import { settleAtStart } from './install-recovery.js';
import { STATE_FILE } from './install-state.js';
import { PluginInstaller } from './installer.js';
import type { KnownEntry } from './known-plugins.js';

/*
 * What a rejected update leaves behind when the record is the list's, or is not there at all
 * (PLUGINS-44 to 46). The rest of settling: install-settle-late.test.ts.
 */

const pin = (version: string) => {
    const release = makeRelease({ id: 'demo', version });
    const entry: KnownEntry = {
        id: 'demo',
        repo: 'o/gameslate-demo',
        version,
        url: `${BASE}/download/v${version}/demo-${version}.zip`,
        sha256: createHash('sha256').update(release.zip).digest('hex'),
        manifest: release.manifest,
    };
    return { release, entry };
};

describe('PLUGINS-44: a rejected update of a plugin from the core list', () => {
    it('PLUGINS-44: is written at the record, though each version has its own URL', async () => {
        const [one, two] = [pin('1.0.0'), pin('1.1.0')];
        const s = setup({
            known: [one.entry],
            inspect: (_d, m) => (m.version === '1.1.0' ? 'broken' : null),
        });
        s.routes.set(one.entry.url, one.release.zip);
        s.routes.set(two.entry.url, two.release.zip);
        await s.make().installKnown('demo', one.entry.sha256);
        const installer = new PluginInstaller({ ...s.options(), known: [two.entry] });
        await expect(installer.installKnown('demo', two.entry.sha256)).rejects.toThrow(
            /1\.0\.0 is still in use/,
        );
        expect(saved().plugins.demo?.failedSha256).toBe(two.entry.sha256);
        expect(saved().plugins.demo?.checkError).toMatch(/1\.0\.0 is still in use/);
    });
});

/* 1.0.0 in plugins/demo, its record gone, and 1.1.0 about to be added by its link */
async function folderWithoutRecord(inspect: (dir: string) => string | null) {
    const s = setup({ inspect: (d, m) => (m.version === '1.1.0' ? inspect(d) : null) });
    await installLatest(s);
    fs.rmSync(path.join(root, STATE_FILE));
    const installer = s.make();
    void s.latest({ version: '1.1.0' });
    const preview = await installer.preview(LATEST);
    return { installer, preview };
}

describe('PLUGINS-45: a folder with no record is kept', () => {
    it('PLUGINS-45: a refused update puts the folder back, at the version its own manifest names', async () => {
        const { installer, preview } = await folderWithoutRecord(() => 'broken');
        await expect(installer.install(LATEST, preview.sha256)).rejects.toThrow();
        expect(versionOn()).toBe('1.0.0');
        expect(saved().loading).toBeNull();
    });

    it('PLUGINS-45: a check that stops the process leaves a mark naming that version', async () => {
        const snap = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-norec-snap-'));
        try {
            const { installer, preview } = await folderWithoutRecord(() => {
                fs.cpSync(root, snap, { recursive: true });
                return null;
            });
            await installer.install(LATEST, preview.sha256);
            fs.rmSync(root, { recursive: true, force: true });
            fs.cpSync(snap, root, { recursive: true });
            settleAtStart(root);
            expect(versionOn()).toBe('1.0.0');
        } finally {
            fs.rmSync(snap, { recursive: true, force: true });
        }
    });

    it("PLUGINS-45: a folder whose manifest can't be read is never lost: the update is refused first", async () => {
        const { installer, preview } = await folderWithoutRecord(() => null);
        fs.writeFileSync(path.join(root, 'plugins/demo/manifest.json'), '{ not json');
        await expect(installer.install(LATEST, preview.sha256)).rejects.toThrow(
            /folder that can't be read/,
        );
        expect(fs.existsSync(path.join(root, 'plugins/demo/manifest.json'))).toBe(true);
        expect(saved().loading).toBeNull();
    });
});

describe('PLUGINS-46: a version that stops the process with no working copy', () => {
    it('PLUGINS-46: is still recorded as failed', async () => {
        await installLatest(setup());
        const sha = 'a'.repeat(64);
        fs.writeFileSync(
            path.join(root, STATE_FILE),
            JSON.stringify({
                ...saved(),
                loading: { id: 'demo', working: null, next: '1.1.0', sha256: sha },
            }),
        );
        settleAtStart(root);
        expect(saved().plugins.demo?.failedSha256).toBe(sha);
    });
});
