import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pinFor } from '../testing/first-start-rig.js';
import { root, setup, versionOn } from '../testing/install-harness.js';
import { STATE_FILE } from './install-state.js';

/*
 * A plugin kept by an update of a Linux install (PLUGINS-72) is a bare folder in
 * `<dataDir>/plugins` with no install record. The core's newer pin is offered over it (PLUGINS-87).
 */

/* a bare folder: installed once, then its record forgotten, as an older install left it */
async function keptCopy(version: string) {
    const old = pinFor('demo', { version });
    const first = setup({ known: [old.entry] });
    first.routes.set(old.entry.url, old.release.zip);
    await first.make().installKnown('demo', old.entry.sha256);
    fs.rmSync(path.join(root, STATE_FILE));
}

describe('PLUGINS-87: a kept plugin older than the pin', () => {
    it('PLUGINS-87: the newer pin is offered over a copy with no install record, and installs over it', async () => {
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

    it('PLUGINS-87: a kept copy as new as the pin gets no offer, and Install still says it is installed', async () => {
        await keptCopy('1.0.0');
        const pin = pinFor('demo', { version: '1.0.0' });
        const s = setup({ known: [pin.entry] });
        const installer = s.make();
        expect(installer.info('demo', path.join(root, 'plugins', 'demo'))?.index).toBeNull();
        await expect(installer.installKnown('demo', pin.entry.sha256)).rejects.toThrow(
            /already installed/,
        );
    });

    it('PLUGINS-87: Remove deletes a kept copy', async () => {
        await keptCopy('0.9.0');
        const pin = pinFor('demo', { version: '1.0.0' });
        const s = setup({ known: [pin.entry] });
        const installer = s.make();
        await installer.remove('demo');
        expect(fs.existsSync(path.join(root, 'plugins', 'demo'))).toBe(false);
    });

    it('PLUGINS-87: a plugin loaded from another folder (a preset) gets no offer from here', () => {
        const pin = pinFor('demo', { version: '1.0.0' });
        const s = setup({
            known: [pin.entry],
            others: [pinFor('demo', { version: '0.9.0' }).release.manifest],
        });
        expect(s.make().info('demo', '/presets/x')).toBeNull();
    });
});
