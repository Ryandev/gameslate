import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { osFor } from '@gameslate/sources';
import { daemonPaths } from '../config/daemon-paths.js';
import { pinFor } from '../testing/first-start-rig.js';
import { root, setup, versionIn, versionOn } from '../testing/install-harness.js';
import { STATE_FILE } from './install-state.js';

/*
 * A plugin kept by an update of a Linux install (PLUGINS-72) is a bare folder in
 * `<dataDir>/plugins` with no install record. The core's newer pin is offered over it (PLUGINS-92).
 * The first group has the folder under the installer's own root; the second takes every folder
 * from `daemonPaths`, as a real install has them: the kept folder is read-only to the daemon and
 * the installs folder wins when both hold a copy.
 */

/* a bare folder: installed once, then its record forgotten, as an older install left it */
async function keptCopy(version: string) {
    const old = pinFor('demo', { version });
    const first = setup({ known: [old.entry] });
    first.routes.set(old.entry.url, old.release.zip);
    await first.make().installKnown('demo', old.entry.sha256);
    fs.rmSync(path.join(root, STATE_FILE));
}

describe('PLUGINS-92: a kept plugin older than the pin, under the installer root', () => {
    it('PLUGINS-92: the newer pin is offered over a copy with no install record, and installs over it', async () => {
        await keptCopy('0.9.0');
        const pin = pinFor('demo', { version: '1.0.0' });
        const s = setup({ known: [pin.entry] });
        s.routes.set(pin.entry.url, pin.release.zip);
        const installer = s.make();
        const dir = path.join(root, 'plugins', 'demo');
        expect(installer.info('demo', dir)?.index).toMatchObject({
            version: '1.0.0',
            sha256: pin.entry.sha256,
        });
        await installer.installKnown('demo', pin.entry.sha256);
        expect(versionOn()).toBe('1.0.0');
        expect(installer.info('demo', dir)?.index).toBeNull();
    });

    it('PLUGINS-92: a kept copy as new as the pin gets no offer, and Install still says it is installed', async () => {
        await keptCopy('1.0.0');
        const pin = pinFor('demo', { version: '1.0.0' });
        const s = setup({ known: [pin.entry] });
        const installer = s.make();
        expect(installer.info('demo', path.join(root, 'plugins', 'demo'))?.index).toBeNull();
        await expect(installer.installKnown('demo', pin.entry.sha256)).rejects.toThrow(
            /already installed/,
        );
    });

    it('PLUGINS-92: Remove deletes a kept copy', async () => {
        await keptCopy('0.9.0');
        const pin = pinFor('demo', { version: '1.0.0' });
        const s = setup({ known: [pin.entry] });
        const installer = s.make();
        await installer.remove('demo');
        expect(fs.existsSync(path.join(root, 'plugins', 'demo'))).toBe(false);
    });

    it('PLUGINS-92: a plugin loaded from another folder (a preset) gets no offer from here', () => {
        const pin = pinFor('demo', { version: '1.0.0' });
        const s = setup({
            known: [pin.entry],
            others: [pinFor('demo', { version: '0.9.0' }).release.manifest],
        });
        expect(s.make().info('demo', '/presets/x')).toBeNull();
    });
});

describe('PLUGINS-92: a kept plugin on a real Linux layout, every folder from daemonPaths', () => {
    const homes: string[] = [];
    afterEach(() => {
        for (const h of homes.splice(0)) fs.rmSync(h, { recursive: true, force: true });
    });

    /* a kept bare folder in `<dataDir>/plugins` at `version`, and an installer over those paths */
    async function realInstall(keptVersion: string, pinVersion: string) {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-kept-home-'));
        homes.push(home);
        const paths = daemonPaths({
            env: {},
            home,
            uid: 1000,
            dirs: osFor('linux').dirs,
            here: '/opt/gameslate',
        });
        const old = pinFor('demo', { version: keptVersion });
        const maker = setup({ known: [old.entry] });
        maker.routes.set(old.entry.url, old.release.zip);
        await maker.make().installKnown('demo', old.entry.sha256);
        fs.mkdirSync(paths.keptPluginsDir, { recursive: true });
        fs.cpSync(path.join(root, 'plugins', 'demo'), path.join(paths.keptPluginsDir, 'demo'), {
            recursive: true,
        });
        const pin = pinFor('demo', { version: pinVersion });
        const s = setup({ known: [pin.entry], paths });
        s.routes.set(pin.entry.url, pin.release.zip);
        const keptDir = path.join(paths.keptPluginsDir, 'demo');
        const installed = path.join(paths.installedRoot, 'plugins', 'demo');
        return { s, pin, keptDir, installed, installer: s.make() };
    }

    it('PLUGINS-92: the card says Update to the pin, Install over it works, and the new copy loads', async () => {
        const { s, pin, keptDir, installed, installer } = await realInstall('0.9.0', '1.0.0');
        expect(installer.info('demo', keptDir)?.index).toMatchObject({
            version: '1.0.0',
            sha256: pin.entry.sha256,
        });
        expect(installer.knownList().map(k => k.id)).not.toContain('demo');
        await installer.installKnown('demo', pin.entry.sha256);
        expect(versionIn(installed)).toBe('1.0.0');
        expect(s.installed().map(p => p.manifest.version)).toEqual(['1.0.0']);
        expect(installer.info('demo', installed)?.index).toBeNull();
    });

    it('PLUGINS-92: a copy as new as the pin gets no offer, and Install says it is installed', async () => {
        const { pin, keptDir, installer } = await realInstall('1.0.0', '1.0.0');
        expect(installer.info('demo', keptDir)?.index).toBeNull();
        await expect(installer.installKnown('demo', pin.entry.sha256)).rejects.toThrow(
            /already installed/,
        );
    });

    it('PLUGINS-92, 67: Remove of a kept copy works though its folder is read-only, and it stays gone after a restart', async () => {
        const { s, keptDir, installer } = await realInstall('0.9.0', '1.0.0');
        await installer.remove('demo');
        expect(s.installed()).toEqual([]);
        const restarted = s.make();
        s.reloadNow();
        expect(s.installed()).toEqual([]);
        expect(restarted.hiddenIds().has('demo')).toBe(true);
        expect(fs.existsSync(keptDir)).toBe(true);
    });

    it('PLUGINS-92, 67: install over a kept copy, then Remove: the old kept copy does not come back after a restart', async () => {
        const { s, pin, installed, installer } = await realInstall('0.9.0', '1.0.0');
        await installer.installKnown('demo', pin.entry.sha256);
        await installer.remove('demo');
        expect(fs.existsSync(installed)).toBe(false);
        const restarted = s.make();
        s.reloadNow();
        expect(s.installed()).toEqual([]);
        expect(restarted.knownList().map(k => k.id)).toContain('demo');
    });

    it('PLUGINS-92, 67: Remove, then Install the pin again: the new copy loads, not the old one', async () => {
        const { s, pin, installed, installer } = await realInstall('0.9.0', '1.0.0');
        await installer.remove('demo');
        await installer.installKnown('demo', pin.entry.sha256);
        const restarted = s.make();
        s.reloadNow();
        expect(s.installed().map(p => p.manifest.version)).toEqual(['1.0.0']);
        expect(versionIn(installed)).toBe('1.0.0');
        expect(restarted.info('demo', installed)).not.toBeNull();
    });

    it('PLUGINS-92: the old kept copy stays on disk under the installs copy, which wins', async () => {
        const { s, pin, keptDir, installer } = await realInstall('0.9.0', '1.0.0');
        await installer.installKnown('demo', pin.entry.sha256);
        expect(versionIn(keptDir)).toBe('0.9.0');
        expect(s.installed().map(p => p.manifest.version)).toEqual(['1.0.0']);
    });
});
