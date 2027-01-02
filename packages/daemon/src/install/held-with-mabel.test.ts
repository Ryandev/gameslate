import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Os, PcGameAccess } from '@mabelguide/sources';
import { firstStartRig, pinFor } from '../testing/first-start-rig.js';
import { makeRelease, type ReleaseOptions } from '../testing/plugin-release.js';
import { root, versionOn } from '../testing/install-harness.js';
import { heldWithMabel, UPDATES_WITH_MABEL } from './held-with-mabel.js';
import { PluginInstaller } from './installer.js';
import { latestManifestUrl, releaseZipUrl, type KnownEntry } from './known-plugins.js';

/*
 * A plugin with a game on the Windows list stays at this Mabel's pin on Windows and updates like
 * the rest on Linux (PLUGINS-102), through the real check on a fake Windows and a fake Linux.
 */

const WINDOWS: Pick<Os, 'games'> = { games: {} as PcGameAccess };
const LINUX: Pick<Os, 'games'> = {};
const LISTED = [{ pluginId: 'demo' }];

/** 'demo' installed from its 1.0.0 pin; `reopen` is this Mabel or a newer one (its index's pin). */
async function installedAt(os: Pick<Os, 'games'>) {
    const pin = pinFor('demo');
    const rig = firstStartRig([pin]);
    await rig.make().installKnown('demo', pin.entry.sha256);
    const publish = (version: string) => {
        const release = makeRelease({ id: 'demo', games: ['demo-game'], version });
        rig.s.routes.set(latestManifestUrl('o/mabel-demo'), JSON.stringify(release.published));
        rig.s.routes.set(releaseZipUrl('o/mabel-demo', 'demo', version), release.zip);
    };
    const reopen = (entry: KnownEntry = pin.entry) =>
        new PluginInstaller({
            ...rig.s.options(),
            known: [entry],
            heldWithMabel: heldWithMabel(os, LISTED),
            fetch: url => {
                rig.requests.push(url);
                return rig.s.net.fetch(url);
            },
        });
    rig.requests.length = 0;
    return { rig, publish, reopen };
}

const nextPin = (rigRoutes: { set: (key: string, zip: Buffer) => unknown }, o: ReleaseOptions) => {
    const next = pinFor('demo', { version: '1.2.0', ...o });
    rigRoutes.set(next.entry.url, next.release.zip);
    return next.entry;
};

const cardOf = (installer: PluginInstaller) =>
    installer.info('demo', path.join(root, 'plugins/demo'));

describe('PLUGINS-102: the Windows PC games keep a plugin at this Mabel’s pin', () => {
    it('PLUGINS-102: only a plugin with a listed game is held, and only where PC games are read', () => {
        expect(heldWithMabel(WINDOWS, LISTED)('demo')).toBe(true);
        expect(heldWithMabel(WINDOWS, LISTED)('other')).toBe(false);
        expect(heldWithMabel(LINUX, LISTED)('demo')).toBe(false);
    });

    it('PLUGINS-102: on Windows a newer release at the link is never asked for, and the card says so', async () => {
        const { rig, publish, reopen } = await installedAt(WINDOWS);
        publish('1.1.0');
        const installer = reopen();
        const outcome = await installer.checkForUpdates();
        expect(outcome.checked).toBe(0);
        expect(rig.requests).toEqual([]);
        expect(versionOn()).toBe('1.0.0');
        expect(cardOf(installer)?.updatesWithMabel).toBe(UPDATES_WITH_MABEL);
    });

    it('PLUGINS-102: on Linux the same plugin updates from its link like the rest, and its card says nothing', async () => {
        const { rig, publish, reopen } = await installedAt(LINUX);
        publish('1.1.0');
        const installer = reopen();
        await installer.checkForUpdates();
        expect(rig.requests).toContain(latestManifestUrl('o/mabel-demo'));
        expect(versionOn()).toBe('1.1.0');
        expect(cardOf(installer)?.updatesWithMabel).toBeUndefined();
    });

    it('PLUGINS-102: the card of a plugin from the index says so, so the page shows no Update automatically', async () => {
        const { reopen } = await installedAt(LINUX);
        expect(cardOf(reopen())?.fromIndex).toBe(true);
    });

    it('PLUGINS-102: on Windows a newer pin installs by itself when it asks for nothing new, with no request to the link', async () => {
        const { rig, publish, reopen } = await installedAt(WINDOWS);
        publish('1.1.0');
        const entry = nextPin(rig.s.routes, {});
        await reopen(entry).applyWaitingUpdates();
        expect(versionOn()).toBe('1.2.0');
        expect(rig.requests).toEqual([entry.url]);
    });

    it('PLUGINS-102: on Windows a newer pin that asks for something new waits for the player’s yes', async () => {
        const { rig, reopen } = await installedAt(WINDOWS);
        const entry = nextPin(rig.s.routes, { folders: ['saves'] });
        const installer = reopen(entry);
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(cardOf(installer)?.update?.version).toBe('1.2.0');
        expect(cardOf(installer)?.update?.wants.length).toBeGreaterThan(0);
        expect(rig.requests).toEqual([]);
    });
});
