import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordFs } from '../testing/fs-recorder.js';
import { BASE, installLatest, LATEST, root, setup, versionOn } from '../testing/install-harness.js';
import { makeRelease } from '../testing/plugin-release.js';
import {
    crashedWhileLoading,
    expectRestartKeepsWorking,
    FIXED,
    installedWithUpdate,
    demoDir,
    saved,
} from '../testing/settle-rig.js';
import { settleAtStart } from './install-recovery.js';
import { STATE_FILE } from './install-state.js';
import { PluginInstaller } from './installer.js';

/*
 * Settling an unfinished install, and what is recorded about a zip that failed (PLUGINS-30, 33 to
 * 49). The order of an install and its half-way failures: install-settle.test.ts.
 */

afterEach(() => vi.restoreAllMocks());

describe('PLUGINS-30: settling', () => {
    it('PLUGINS-30: settling twice: the second run changes nothing', async () => {
        const s = await crashedWhileLoading();
        settleAtStart(root);
        const once = fs.readFileSync(path.join(root, STATE_FILE), 'utf8');
        const { log } = recordFs(root);
        settleAtStart(root);
        expect(fs.readFileSync(path.join(root, STATE_FILE), 'utf8')).toBe(once);
        expect(log.filter(l => l.startsWith('rename'))).toEqual([]);
        vi.restoreAllMocks();
        expectRestartKeepsWorking(s);
    });

    it('PLUGINS-30: a plugin that had no version before is removed', async () => {
        const s = setup();
        const o = s.options();
        let loading = false;
        const dying = new PluginInstaller({
            ...o,
            reload: () => {
                loading = true;
                return new Promise<void>(() => {});
            },
        });
        s.latest();
        const preview = await s.make().preview(LATEST);
        void dying.install(LATEST, preview.sha256);
        await vi.waitFor(() => expect(loading).toBe(true));
        settleAtStart(root);
        expect(fs.existsSync(demoDir())).toBe(false);
        expect(saved()).toMatchObject({ plugins: {}, loading: null });
    });
});

describe('PLUGINS-33: an unfinished mark is settled before the next operation', () => {
    it("PLUGINS-33: another plugin's install settles it first", async () => {
        const s = await crashedWhileLoading();
        const next = s.make();
        const other = makeRelease({ id: 'other', games: ['other-game'] });
        const otherBase = `${BASE}/download/other`;
        s.routes.set(`${otherBase}/other-1.0.0.zip`, other.zip);
        s.routes.set(
            `${otherBase}/manifest.json`,
            JSON.stringify({
                ...other.published,
                bundle: { ...other.published.bundle, url: `${otherBase}/other-1.0.0.zip` },
            }),
        );
        const preview = await next.preview(`${otherBase}/manifest.json`);
        await next.install(`${otherBase}/manifest.json`, preview.sha256);
        expect(versionOn()).toBe('1.0.0');
        expect(versionOn('other')).toBe('1.0.0');
        expect(saved().loading).toBeNull();
        expectRestartKeepsWorking(s);
    });

    it('PLUGINS-33, PLUGINS-41: the next check settles it first: the bad copy is not kept as the good one, nor tried again', async () => {
        const s = await crashedWhileLoading();
        const next = s.make();
        await next.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(saved().plugins.demo?.version).toBe('1.0.0');
        expect(fs.existsSync(path.join(root, 'working/demo'))).toBe(false);
        expect(saved().loading).toBeNull();
    });

    it('PLUGINS-33: a retry that fails after a crash puts back 1.0.0, never the copy that was loading', async () => {
        const s = await crashedWhileLoading({ refuse: '1.1.0' });
        await s.make().checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expectRestartKeepsWorking(s);
    });

    it('PLUGINS-33: a mark that cannot be settled refuses the operation, naming the plugin', async () => {
        const s = await crashedWhileLoading();
        const next = s.make();
        recordFs(root, line => line === 'rename working/demo -> plugins/demo');
        await expect(next.checkForUpdates()).rejects.toThrow(/demo/);
        vi.restoreAllMocks();
        expect(saved().loading).not.toBeNull();
        expectRestartKeepsWorking(s);
    });
});

describe('PLUGINS-34: the daemon starts, whatever it finds', () => {
    it('PLUGINS-34: a damaged record touches no folder, and the start goes on', async () => {
        const s = await crashedWhileLoading();
        fs.writeFileSync(path.join(root, STATE_FILE), '{ not json');
        const outcome = settleAtStart(root);
        expect(outcome.unsettled.size).toBe(0);
        expect(fs.existsSync(path.join(root, 'working/demo'))).toBe(true);
        expect(versionOn()).toBe('1.1.0');
        expect(s.make().damaged).not.toBeNull();
    });

    it('PLUGINS-34: a folder in use is logged, the start goes on, and that plugin is not loaded that time', async () => {
        await crashedWhileLoading();
        recordFs(root, line => line === 'rename working/demo -> plugins/demo');
        const outcome = settleAtStart(root);
        expect([...outcome.unsettled]).toEqual(['demo']);
        expect(saved().loading).not.toBeNull();
    });

    it('PLUGINS-34: another GameSlate on the port settles nothing', async () => {
        await crashedWhileLoading();
        const outcome = settleAtStart(root, { portFree: false });
        expect(outcome.unsettled.size).toBe(0);
        expect(saved().loading).not.toBeNull();
        expect(versionOn()).toBe('1.1.0');
        expect(fs.existsSync(path.join(root, 'working/demo'))).toBe(true);
    });
});

describe('PLUGINS-36, 37, 38, 39: what is recorded, and when it is tried again', () => {
    it('PLUGINS-36: a zip that says another plugin is charged to the plugin whose manifest published it', async () => {
        const s = setup();
        const demo = await installLatest(s);
        const other = makeRelease({ id: 'other', games: ['other-game'] });
        const otherBase = `${BASE}/download/other`;
        s.routes.set(`${otherBase}/other-1.0.0.zip`, other.zip);
        s.routes.set(
            `${otherBase}/manifest.json`,
            JSON.stringify({
                ...other.published,
                bundle: { ...other.published.bundle, url: `${otherBase}/other-1.0.0.zip` },
            }),
        );
        const preview = await demo.preview(`${otherBase}/manifest.json`);
        await demo.install(`${otherBase}/manifest.json`, preview.sha256);
        /* demo's manifest now promises 1.1.0 but its zip is other's 1.0.0 */
        const lie = makeRelease({ version: '1.1.0' });
        const zipUrl = `${BASE}/download/v1.1.0/other-1.0.0.zip`;
        s.routes.set(zipUrl, other.zip);
        s.routes.set(
            LATEST,
            JSON.stringify({
                ...lie.published,
                bundle: { url: zipUrl, sha256: other.published.bundle?.sha256 },
            }),
        );
        await demo.checkForUpdates();
        expect(saved().plugins.demo?.failedSha256).toBe(other.published.bundle?.sha256);
        expect(saved().plugins.demo?.checkError).toMatch(/^1\.1\.0 couldn't be installed/);
        expect(saved().plugins.other?.failedSha256).toBeNull();
        expect(saved().plugins.other?.checkError).toBeNull();
    });

    it("PLUGINS-36: a zip added by its own URL, with no published manifest, writes to no other plugin's record", async () => {
        const s = setup({ inspect: (_d, m) => (m.version === '9.0.0' ? 'x' : null) });
        const installer = await installLatest(s);
        const rogue = makeRelease({ version: '9.0.0' });
        const zipUrl = 'https://example.com/rogue/demo-9.0.0.zip';
        s.routes.set(zipUrl, rogue.zip);
        const preview = await installer.preview(zipUrl);
        await expect(installer.install(zipUrl, preview.sha256)).rejects.toThrow(/9\.0\.0/);
        expect(saved().plugins.demo?.failedSha256).toBeNull();
        expect(saved().plugins.demo?.checkError).toBeNull();
        expect(saved().plugins.demo?.version).toBe('1.0.0');
    });

    it('PLUGINS-37: a lost connection is tried again at the next hourly check, not every minute', async () => {
        const { s, installer } = await installedWithUpdate();
        const zips = [...s.routes].filter(([url]) => url.endsWith('.zip'));
        await installer.setAutoUpdate('demo', false);
        await installer.checkForUpdates();
        for (const [url] of zips) s.routes.delete(url);
        await installer.setAutoUpdate('demo', true);
        const asked = () => s.net.requests.filter(u => u.endsWith('.zip')).length;
        const first = asked();
        expect(first).toBeGreaterThan(0);
        await installer.applyWaitingUpdates();
        await installer.applyWaitingUpdates();
        expect(asked()).toBe(first);
        for (const [url, route] of zips) s.routes.set(url, route);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    it("PLUGINS-38: a version this PC can't take is dropped and said, but its zip is not recorded", async () => {
        const { s, installer } = await installedWithUpdate({
            pcProblem: m => (m.version === '1.1.0' ? 'a game folder is missing' : null),
        });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(saved().plugins.demo?.failedSha256).toBeNull();
        expect(saved().plugins.demo?.checkError).toMatch(/^1\.1\.0 couldn't be installed/);
        const asked = () => s.net.requests.filter(u => u.endsWith('.zip')).length;
        const first = asked();
        await installer.applyWaitingUpdates();
        expect(asked()).toBe(first);
    });

    it("PLUGINS-38: a game another plugin provides is this PC's fault, not the zip's", async () => {
        const s = setup({
            others: [makeRelease({ id: 'rival', games: ['demo-game2'] }).manifest],
        });
        const installer = await installLatest(s);
        s.latest({ version: '1.1.0', games: ['demo-game', 'demo-game2'] });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(saved().plugins.demo?.failedSha256).toBeNull();
        expect(saved().plugins.demo?.checkError).toMatch(/^1\.1\.0 couldn't be installed/);
    });

    it("PLUGINS-39: a version that stopped the process is recorded by the start that settles it, and isn't installed again", async () => {
        const s = await crashedWhileLoading();
        const sha = makeRelease({ version: '1.1.0' }).published.bundle?.sha256;
        expect(saved().loading).toMatchObject({ id: 'demo', next: '1.1.0', sha256: sha });
        settleAtStart(root);
        expect(saved().plugins.demo?.failedSha256).toBe(sha);
        expect(saved().plugins.demo?.checkError).toBe(
            `1.1.0 couldn't be installed: ${FIXED}, 1.0.0 is still in use`,
        );
        s.reloadNow();
        await s.make().checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expectRestartKeepsWorking(s);
    });
});
