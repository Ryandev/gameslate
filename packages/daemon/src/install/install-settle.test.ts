import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadQuickJs } from '@mabelguide/sdk/host';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { inspectForInstall } from '../plugins/loader.js';
import { recordFs } from '../testing/fs-recorder.js';
import { installLatest, root, setup, versionOn } from '../testing/install-harness.js';
import {
    expectRestartKeepsWorking,
    installedWithUpdate,
    KEPT,
    MARKED,
    saved,
    SWAPPED_IN,
} from '../testing/settle-rig.js';
import { settleAtStart } from './install-recovery.js';
import { STATE_FILE } from './install-state.js';
import { PluginInstaller } from './installer.js';

/*
 * What an install leaves when a step fails half-way (PLUGINS-31, 32): every test ends in a
 * restart, and "1.0.0 is on disk, recorded and loads". Settling and what is recorded:
 * install-settle-recovery.test.ts.
 */

afterEach(() => vi.restoreAllMocks());

describe('PLUGINS-31: the order of an install, as it happens', () => {
    it('PLUGINS-31: the sequence: mark, the folders, the record that ends the mark, then the working copy goes', async () => {
        const { installer } = await installedWithUpdate();
        const { log } = recordFs(root);
        await installer.checkForUpdates();
        expect(log).toEqual([
            'record mark=none demo=1.0.0',
            'delete working/demo',
            MARKED,
            /* the zip's hash joins the mark once its check passed (PLUGINLOAD-46) */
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

    it('a check that answers later (game by game) is waited for, and its refusal is a failed check', async () => {
        const s = setup({
            inspect: async (_dir, manifest) => {
                await new Promise(resolve => setImmediate(resolve));
                return manifest.version === '1.0.0' ? null : 'b: its code is broken';
            },
        });
        const installer = await installLatest(s);
        const bad = s.latest({ version: '1.1.0', live: 'x' });
        await installer.checkForUpdates();
        expect(saved().plugins.demo?.failedSha256).toBe(bad.published.bundle?.sha256);
        expect(versionOn()).toBe('1.0.0');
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
                "1.1.0 couldn't be installed: it didn't pass Mabel's checks, 1.0.0 is still in use",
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
