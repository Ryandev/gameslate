import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { firstStartRig, pinFor } from '../testing/first-start-rig.js';
import { makeRelease, type ReleaseOptions } from '../testing/plugin-release.js';
import { root, versionOn } from '../testing/install-harness.js';
import { releaseZipUrl, latestManifestUrl, type KnownEntry } from './known-plugins.js';
import { UPDATE_WAIT_MS } from './update-check.js';

/*
 * A Mabel whose own list pins a newer version than what is installed brings that version at the
 * first check, with no wait (PLUGINS-111); a version newer than the pin waits its day as ever.
 */

const HOUR_MS = 60 * 60 * 1000;
const REPO = 'o/mabel-demo';

/** 'demo' installed from a Mabel whose list pins 1.0.0, its first look done, a clock the test steps. */
async function installedUnderOldMabel() {
    const clock = { at: 1000 };
    const pin = pinFor('demo');
    const rig = firstStartRig([pin], () => clock.at);
    const old = rig.make();
    await old.installKnown('demo', pin.entry.sha256);
    const publish = (version: string, more: ReleaseOptions = {}) => {
        const release = makeRelease({ id: 'demo', games: ['demo-game'], version, ...more });
        rig.s.routes.set(latestManifestUrl(REPO), JSON.stringify(release.published));
        rig.s.routes.set(releaseZipUrl(REPO, 'demo', version), release.zip);
    };
    /* the check that takes the player's own install's first look, with nothing newer to find */
    publish('1.0.0');
    await old.checkForUpdates();
    /* the new Mabel: its list pins another version, served where the pin says */
    const newMabel = (version: string, more: ReleaseOptions = {}, switchOn = true) => {
        const next: KnownEntry = pinFor('demo', { version, ...more }).entry;
        const release = pinFor('demo', { version, ...more }).release;
        rig.s.routes.set(next.url, release.zip);
        return rig.make({ known: [next], updatesOn: () => switchOn });
    };
    const pendingOf = (installer: ReturnType<typeof newMabel>) =>
        installer.info('demo', path.join(root, 'plugins/demo'))?.update ?? null;
    return { clock, rig, publish, newMabel, pendingOf };
}

describe('PLUGINS-111: this Mabel’s own pin is the update, with no wait', () => {
    it('a Mabel that pins the next version moves the plugin at the first check, nothing pressed', async () => {
        const { publish, newMabel } = await installedUnderOldMabel();
        publish('1.2.0');
        const installer = newMabel('1.2.0');
        expect(versionOn()).toBe('1.0.0');
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.2.0');
    });

    it('a zip newer than the pin is not installed at that check, and waits its day from the next', async () => {
        const { clock, rig, publish, newMabel, pendingOf } = await installedUnderOldMabel();
        publish('1.3.0');
        const installer = newMabel('1.2.0');
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.2.0');
        expect(rig.requests).not.toContain(releaseZipUrl(REPO, 'demo', '1.3.0'));
        /* the next check starts its day */
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.2.0');
        expect(pendingOf(installer)).toMatchObject({ version: '1.3.0', automatic: true });
        clock.at += HOUR_MS;
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.2.0');
        clock.at += UPDATE_WAIT_MS;
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.3.0');
    });

    it('a pin that asks for something new still waits for the player’s yes', async () => {
        const { publish, newMabel, pendingOf } = await installedUnderOldMabel();
        publish('1.2.0', { folders: ['saves'] });
        const installer = newMabel('1.2.0', { folders: ['saves'] });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(pendingOf(installer)?.version).toBe('1.2.0');
        expect(pendingOf(installer)?.wants.length).toBeGreaterThan(0);
    });

    it('PLUGINS-110: with the switch off the pin waits, and installs when it is turned on', async () => {
        const { publish, newMabel, pendingOf, rig } = await installedUnderOldMabel();
        publish('1.2.0');
        const off = newMabel('1.2.0', {}, false);
        await off.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(pendingOf(off)?.version).toBe('1.2.0');
        const on = rig.make({ known: [pinFor('demo', { version: '1.2.0' }).entry] });
        await on.applyWaitingUpdates();
        expect(versionOn()).toBe('1.2.0');
    });

    it('a pin that fails to install does not shut out the link’s newer version at a later check', async () => {
        const { clock, rig, publish, newMabel } = await installedUnderOldMabel();
        publish('1.3.0');
        const installer = newMabel('1.2.0');
        /* the loader refuses the pin: its zip is recorded as failed */
        rig.s.world.refuse = '1.2.0';
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        /* the next checks, a day apart: the link's 1.3.0 waits out its day and goes in */
        clock.at += HOUR_MS;
        await installer.checkForUpdates();
        clock.at += UPDATE_WAIT_MS;
        await installer.checkForUpdates();
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.3.0');
    });

    it('a pin that waits for a yes does not shut out a newer link version that asks for nothing', async () => {
        const { clock, publish, newMabel, pendingOf } = await installedUnderOldMabel();
        publish('1.3.0');
        const installer = newMabel('1.2.0', { folders: ['saves'] });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(pendingOf(installer)?.version).toBe('1.3.0');
        clock.at += HOUR_MS;
        await installer.checkForUpdates();
        clock.at += UPDATE_WAIT_MS;
        await installer.checkForUpdates();
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.3.0');
    });
});
