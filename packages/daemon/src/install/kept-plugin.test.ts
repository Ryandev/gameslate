import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pinFor } from '../testing/first-start-rig.js';
import { root, setup, versionOn } from '../testing/install-harness.js';
import { STATE_FILE } from './install-state.js';

/*
 * A plugin kept by an update of a Linux install (PLUGINS-72) is a bare folder in
 * `<dataDir>/plugins` with no install record. The core's newer pin is offered over it (NOT BUILT, italic in the spec:
 * these tests hold the harness's layout only, where the folder is under `installed/plugins`. A real Linux
 * update keeps them in `<dataDir>/plugins`, which the offer does not look in, so nothing here claims it works
 * on a real install; it is italic in the spec until it does).
 */

/* a bare folder: installed once, then its record forgotten, as an older install left it */
async function keptCopy(version: string) {
    const old = pinFor('demo', { version });
    const first = setup({ known: [old.entry] });
    first.routes.set(old.entry.url, old.release.zip);
    await first.make().installKnown('demo', old.entry.sha256);
    fs.rmSync(path.join(root, STATE_FILE));
}

describe('The kept-plugin offer, on the test harness layout only (not built on a real install): a kept plugin older than the pin', () => {
    it('harness layout: the newer pin is offered over a copy with no install record, and installs over it', async () => {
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

    it('harness layout: a kept copy as new as the pin gets no offer, and Install still says it is installed', async () => {
        await keptCopy('1.0.0');
        const pin = pinFor('demo', { version: '1.0.0' });
        const s = setup({ known: [pin.entry] });
        const installer = s.make();
        expect(installer.info('demo', path.join(root, 'plugins', 'demo'))?.index).toBeNull();
        await expect(installer.installKnown('demo', pin.entry.sha256)).rejects.toThrow(
            /already installed/,
        );
    });

    it('harness layout: Remove deletes a kept copy', async () => {
        await keptCopy('0.9.0');
        const pin = pinFor('demo', { version: '1.0.0' });
        const s = setup({ known: [pin.entry] });
        const installer = s.make();
        await installer.remove('demo');
        expect(fs.existsSync(path.join(root, 'plugins', 'demo'))).toBe(false);
    });

    it('harness layout: a plugin loaded from another folder (a preset) gets no offer from here', () => {
        const pin = pinFor('demo', { version: '1.0.0' });
        const s = setup({
            known: [pin.entry],
            others: [pinFor('demo', { version: '0.9.0' }).release.manifest],
        });
        expect(s.make().info('demo', '/presets/x')).toBeNull();
    });
});
