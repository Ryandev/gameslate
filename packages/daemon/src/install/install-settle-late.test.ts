import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordFs } from '../testing/fs-recorder.js';
import { installLatest, root, setup, versionOn } from '../testing/install-harness.js';
import { makeRelease } from '../testing/plugin-release.js';
import {
    crashedWhileLoading,
    expectRestartKeepsWorking,
    installedWithUpdate,
    saved,
} from '../testing/settle-rig.js';
import { ThreadFailure } from '../plugins/thread-failure.js';
import { settleAtStart } from './install-recovery.js';

/*
 * What a check that stops the process, a mark from an earlier run, a plugin whose folder is gone
 * and another URL leave behind (PLUGINS-40 to 43). The rest of settling: install-settle-recovery.test.ts.
 */

afterEach(() => vi.restoreAllMocks());

const RENAME_BACK = 'rename working/demo -> plugins/demo';

describe('PLUGINS-40: the mark is written before the plugin is checked', () => {
    it('PLUGINS-40: a check that stops the process leaves the mark, with no hash: the start records nothing and the zip is tried again (PLUGINLOAD-46)', async () => {
        const snap = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-crash-snap-'));
        try {
            let held: string | null | undefined;
            const rig = setup({
                /* the service stops inside the check: the disk is as it is at that moment */
                inspect: (_dir, manifest) => {
                    if (manifest.version !== '1.1.0') return null;
                    held = saved().loading?.sha256;
                    fs.cpSync(root, snap, { recursive: true });
                    return null;
                },
            });
            const installer = await installLatest(rig);
            rig.latest({ version: '1.1.0' });
            await installer.checkForUpdates();
            expect(held).toBeNull();
            fs.rmSync(root, { recursive: true, force: true });
            fs.cpSync(snap, root, { recursive: true });
            expect(saved().loading?.next).toBe('1.1.0');
            settleAtStart(root);
            expect(saved().plugins.demo?.failedSha256).toBeNull();
            expect(versionOn()).toBe('1.0.0');
            rig.reloadNow();
            await rig.make().checkForUpdates();
            expect(versionOn()).toBe('1.1.0');
        } finally {
            fs.rmSync(snap, { recursive: true, force: true });
        }
    });

    it("PLUGINS-40: a load that stops the process leaves the mark with the zip's hash: the start records it and it isn't installed again", async () => {
        const snap = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-crash-snap-'));
        try {
            const rig = setup({
                /* the process dies in the reload, after the check passed */
                beforeReload: () => {
                    fs.cpSync(root, snap, { recursive: true });
                },
            });
            const installer = await installLatest(rig);
            const bad = rig.latest({ version: '1.1.0' });
            await installer.checkForUpdates();
            fs.rmSync(root, { recursive: true, force: true });
            fs.cpSync(snap, root, { recursive: true });
            settleAtStart(root);
            expect(saved().plugins.demo?.failedSha256).toBe(bad.published.bundle?.sha256);
            expect(versionOn()).toBe('1.0.0');
        } finally {
            fs.rmSync(snap, { recursive: true, force: true });
        }
    });

    it('PLUGINS-40: what this PC cannot take is refused before the mark, with no plugin code run', async () => {
        const { installer } = await installedWithUpdate({
            pcProblem: m => (m.version === '1.1.0' ? 'a game folder is missing' : null),
        });
        const { log } = recordFs(root);
        await installer.checkForUpdates();
        expect(log.filter(l => l.startsWith('record mark=demo'))).toEqual([]);
    });
});

describe('PLUGINLOAD-46: a thread that fails says nothing of the zip', () => {
    const failing = (words: string) => (_dir: string, manifest: { version: string }) => {
        if (manifest.version === '1.1.0') throw new ThreadFailure(words);
        return null;
    };

    it('PLUGINLOAD-46: a thread that could not start, died or timed out leaves the hash unmarked, and is said as a failure of the checks', async () => {
        for (const words of [
            'the check of demo failed: no thread',
            'the check of demo stopped (exit 1)',
            'the check of demo did not end in time',
        ]) {
            const rig = setup({ inspect: failing(words) });
            const installer = await installLatest(rig);
            rig.latest({ version: '1.1.0' });
            await installer.checkForUpdates();
            const entry = saved().plugins.demo;
            expect(entry?.failedSha256).toBeNull();
            expect(entry?.checkError).toBe(
                "1.1.0 couldn't be installed: Mabel couldn't run its checks on it, 1.0.0 is still in use",
            );
            expect(saved().loading).toBeNull();
            expect(versionOn()).toBe('1.0.0');
            /* no words of the thread are shown */
            expect(JSON.stringify(entry)).not.toContain(words);
            /* the zip is tried again at the next check */
            rig.reloadNow();
        }
    });

    it('PLUGINLOAD-46: what the plugin’s own code says is still a fault of its bytes', async () => {
        const rig = setup({
            inspect: (_dir, manifest) => (manifest.version === '1.1.0' ? 'it threw' : null),
        });
        const installer = await installLatest(rig);
        const bad = rig.latest({ version: '1.1.0' });
        await installer.checkForUpdates();
        expect(saved().plugins.demo?.failedSha256).toBe(bad.published.bundle?.sha256);
    });
});

describe('PLUGINS-41: a mark from an earlier run', () => {
    it("PLUGINS-41: one the start couldn't settle is recorded when an operation settles it", async () => {
        const s = await crashedWhileLoading();
        const sha = saved().loading?.sha256;
        recordFs(root, line => line === RENAME_BACK);
        expect([...settleAtStart(root).unsettled]).toEqual(['demo']);
        vi.restoreAllMocks();
        await s.make().checkForUpdates();
        expect(saved().plugins.demo?.failedSha256).toBe(sha);
        expect(versionOn()).toBe('1.0.0');
        expectRestartKeepsWorking(s);
    });
});

describe('PLUGINS-42, 43: a missing folder, and another URL', () => {
    it('PLUGINS-42: an update to a plugin whose folder is gone that does not load leaves no folder, not the broken one', async () => {
        const { installer } = await installedWithUpdate({ refuse: '1.1.0' });
        fs.rmSync(path.join(root, 'plugins/demo'), { recursive: true, force: true });
        await installer.checkForUpdates();
        expect(fs.existsSync(path.join(root, 'plugins/demo'))).toBe(false);
        expect(saved().loading).toBeNull();
    });

    it("PLUGINS-43: a zip from another URL whose manifest claims an installed plugin's id writes to no record", async () => {
        const s = setup({ inspect: (_d, m) => (m.version === '9.0.0' ? 'x' : null) });
        const installer = await installLatest(s);
        const other = makeRelease({ version: '9.0.0' });
        const base = 'https://example.com/other';
        s.routes.set(`${base}/demo-9.0.0.zip`, other.zip);
        s.routes.set(
            `${base}/manifest.json`,
            JSON.stringify({
                ...other.published,
                bundle: { ...other.published.bundle, url: `${base}/demo-9.0.0.zip` },
            }),
        );
        const preview = await installer.preview(`${base}/manifest.json`);
        await expect(installer.install(`${base}/manifest.json`, preview.sha256)).rejects.toThrow(
            /9\.0\.0/,
        );
        expect(saved().plugins.demo?.failedSha256).toBeNull();
        expect(saved().plugins.demo?.checkError).toBeNull();
    });
});
