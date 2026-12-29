import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadQuickJs } from '@gameslate/sdk/host';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { inspectForInstall } from '../plugins/loader.js';
import { recordFs } from '../testing/fs-recorder.js';
import { BASE, installLatest, LATEST, root, setup, versionOn } from '../testing/install-harness.js';
import { makeRelease } from '../testing/plugin-release.js';
import { settleAtStart } from './install-recovery.js';
import { readInstallState, STATE_FILE } from './install-state.js';
import { PluginInstaller } from './installer.js';

/*
 * What an install leaves when a step fails half-way (PLUGINS-30 to 39): every test ends in a
 * restart, and "1.0.0 is on disk, recorded and loads".
 */

afterEach(() => vi.restoreAllMocks());

const saved = () => readInstallState(root);
const demoDir = () => path.join(root, 'plugins/demo');
const MARKED = 'record mark=demo:1.1.0 demo=1.0.0';
const SWAPPED_IN = 'rename staging/demo -> plugins/demo';
const KEPT = 'rename plugins/demo -> working/demo';
const FIXED = "it didn't load";

/* a start after the failure: settle, load what is there, and look at the plugin */
function expectRestartKeepsWorking(s: ReturnType<typeof setup>) {
    settleAtStart(root);
    s.reloadNow();
    const restarted = s.make();
    expect(restarted.damaged).toBeNull();
    expect(versionOn()).toBe('1.0.0');
    expect(fs.existsSync(path.join(root, 'working/demo'))).toBe(false);
    expect(saved().loading).toBeNull();
    expect(saved().plugins.demo?.version).toBe('1.0.0');
    expect(
        s
            .installed()
            .filter(p => p.manifest.id === 'demo')
            .map(p => p.manifest.version),
    ).toEqual(['1.0.0']);
    expect(restarted.info('demo', demoDir())).not.toBeNull();
}

async function installedWithUpdate(opts: Parameters<typeof setup>[0] = {}) {
    const s = setup(opts);
    const installer = await installLatest(s);
    s.latest({ version: '1.1.0' });
    return { s, installer };
}

describe('PLUGINS-31: the order of an install, as it happens', () => {
    it('PLUGINS-31: the sequence: mark, the folders, the record that ends the mark, then the working copy goes', async () => {
        const { installer } = await installedWithUpdate();
        const { log } = recordFs(root);
        await installer.checkForUpdates();
        expect(log).toEqual([
            'record mark=none demo=1.0.0',
            'delete working/demo',
            MARKED,
            'delete working/demo',
            KEPT,
            SWAPPED_IN,
            'record mark=none demo=1.1.0',
            'delete working/demo',
        ]);
    });

    it('PLUGINS-31: a load that fails puts the folders back before the mark ends', async () => {
        const { s, installer } = await installedWithUpdate({ refuse: '1.1.0' });
        const { log } = recordFs(root);
        await installer.checkForUpdates();
        const back = log.indexOf('rename working/demo -> plugins/demo');
        /* the first record after the swap is the one that ends the mark */
        const ended = log.findIndex(
            (l, i) => i > log.indexOf(SWAPPED_IN) && l.startsWith('record mark=none'),
        );
        expect(log.indexOf(MARKED)).toBeLessThan(log.indexOf(KEPT));
        expect(back).toBeGreaterThan(log.indexOf(SWAPPED_IN));
        expect(ended).toBeGreaterThan(back);
        expect(log.slice(back - 1, back)).toEqual(['delete plugins/demo']);
        expectRestartKeepsWorking(s);
    });

    it('PLUGINS-31: a working copy that cannot be deleted after the record is logged: the install stays done', async () => {
        const { s, installer } = await installedWithUpdate();
        recordFs(root, (line, log) => {
            return line === 'delete working/demo' && log.includes('record mark=none demo=1.1.0');
        });
        await installer.checkForUpdates();
        expect(saved().plugins.demo?.version).toBe('1.1.0');
        expect(saved().plugins.demo?.checkError).toBeNull();
        expect(saved().loading).toBeNull();
        expect(fs.existsSync(path.join(root, 'working/demo'))).toBe(true);
        vi.restoreAllMocks();
        settleAtStart(root);
        expect(fs.existsSync(path.join(root, 'working'))).toBe(false);
        expect(versionOn()).toBe('1.1.0');
        s.reloadNow();
        expect(s.installed().map(p => p.manifest.version)).toEqual(['1.1.0']);
    });
});

describe('PLUGINS-32: a step that fails half-way', () => {
    it('PLUGINS-32: the second rename of the swap fails: the working version is back, and a restart loads it', async () => {
        const { s, installer } = await installedWithUpdate();
        recordFs(root, line => line === SWAPPED_IN);
        await installer.checkForUpdates();
        vi.restoreAllMocks();
        expect(versionOn()).toBe('1.0.0');
        expectRestartKeepsWorking(s);
    });

    it('PLUGINS-32: a reload that throws: the working version is back, and a restart loads it', async () => {
        const { s, installer: first } = await installedWithUpdate();
        const o = s.options();
        let calls = 0;
        const installer = new PluginInstaller({
            ...o,
            reload: () => {
                calls++;
                if (calls === 1) return Promise.reject(new Error('reload broke'));
                return o.reload();
            },
        });
        expect(first).not.toBe(installer);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expectRestartKeepsWorking(s);
    });

    it('PLUGINS-32: the record cannot be written: the working version is back, and a restart loads it', async () => {
        const { s, installer } = await installedWithUpdate();
        recordFs(root, line => line === 'record mark=none demo=1.1.0');
        await installer.checkForUpdates();
        vi.restoreAllMocks();
        expect(versionOn()).toBe('1.0.0');
        expectRestartKeepsWorking(s);
    });

    it('PLUGINS-32, PLUGINS-35: a plugin whose live.js throws while it is checked is a failed check, in fixed words, and its zip is recorded', async () => {
        const quickJs = await loadQuickJs();
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-settle-home-'));
        try {
            const s = setup({
                /* the real checks, which run the plugin's code, on the update only: the first
                 * version is a bare stub */
                inspect: (dir, manifest) =>
                    manifest.version === '1.0.0'
                        ? null
                        : inspectForInstall(quickJs, dir, manifest, {
                              coreVersion: '9.9.9',
                              log: () => {},
                              gameFolders: gameFolderRoots(home, () => {}),
                          }),
            });
            const installer = await installLatest(s);
            const bad = s.latest({
                version: '1.1.0',
                live: 'throw new Error("the secret it read");',
            });
            const sha = bad.published.bundle?.sha256;
            await installer.checkForUpdates();
            const entry = saved().plugins.demo;
            expect(entry?.failedSha256).toBe(sha);
            expect(entry?.checkError).toBe(
                "1.1.0 couldn't be installed: it didn't pass GameSlate's checks, 1.0.0 is still in use",
            );
            expect(fs.readFileSync(path.join(root, STATE_FILE), 'utf8')).not.toMatch(/secret/);
            const fetched = s.net.requests.filter(u => u.endsWith('.zip')).length;
            await installer.applyWaitingUpdates();
            expect(s.net.requests.filter(u => u.endsWith('.zip')).length).toBe(fetched);
            expectRestartKeepsWorking(s);
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    });
});

/* the process dies while the new version loads: nothing after the reload runs */
async function crashedWhileLoading(opts: Parameters<typeof setup>[0] = {}) {
    const { s, installer: first } = await installedWithUpdate(opts);
    const o = s.options();
    let loading = false;
    const dying = new PluginInstaller({
        ...o,
        reload: () => {
            loading = true;
            return new Promise<void>(() => {});
        },
    });
    expect(first).not.toBe(dying);
    void dying.checkForUpdates();
    await vi.waitFor(() => expect(loading).toBe(true));
    return s;
}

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

    it('PLUGINS-33: a retry of the same update settles it first, so the bad copy is not kept as the good one', async () => {
        const s = await crashedWhileLoading();
        const next = s.make();
        await next.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
        expect(saved().plugins.demo?.version).toBe('1.1.0');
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
