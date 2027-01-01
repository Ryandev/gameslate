import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { savePluginUpdateChecks } from '../config/daemon-config.js';
import { pluginSwitchOn } from './update-switch.js';
import { firstStartRig, pinFor } from '../testing/first-start-rig.js';
import { makeRelease, type ReleaseOptions } from '../testing/plugin-release.js';
import { root, versionOn } from '../testing/install-harness.js';
import { STATE_FILE } from './install-state.js';
import { PLAYER_INSTALLS_FILE } from './player-installs.js';
import { latestManifestUrl, releaseZipUrl, type KnownEntry } from './known-plugins.js';

/*
 * An update that asks for nothing new waits a day before it installs by itself (PLUGINS-101), and
 * the first check after the player's own install takes the newest at once (PLUGINS-98).
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const REPO = 'o/mabel-demo';

/** An index plugin the player installed from its pin at time 1000, a clock the test steps, and a
 * network that serves what the test publishes. */
async function installedByPlayer() {
    const clock = { at: 1000 };
    const pin = pinFor('demo');
    const entry: KnownEntry = {
        ...pin.entry,
        repo: REPO,
        url: releaseZipUrl(REPO, 'demo', '1.0.0'),
    };
    const rig = firstStartRig([{ release: pin.release, entry }], () => clock.at);
    rig.s.routes.set(entry.url, pin.release.zip);
    const installer = rig.make();
    await installer.installKnown('demo', entry.sha256);
    const publish = (version: string, more: ReleaseOptions = {}) => {
        const release = makeRelease({ id: 'demo', games: ['demo-game'], version, ...more });
        rig.s.routes.set(latestManifestUrl(REPO), JSON.stringify(release.published));
        rig.s.routes.set(releaseZipUrl(REPO, 'demo', version), release.zip);
        return release;
    };
    /* the check that takes the player's own install's first look, with nothing newer to find */
    const firstLook = async () => {
        publish('1.0.0');
        await installer.checkForUpdates();
    };
    const pendingOf = () => installer.info('demo', path.join(root, 'plugins/demo'))?.update ?? null;
    return { clock, rig, installer, publish, firstLook, pendingOf, entry };
}

describe('PLUGINS-101: an update waits a day before it installs by itself', () => {
    it('a check a day later that names the same zip installs it; one sooner does not', async () => {
        const { clock, installer, publish, firstLook, pendingOf } = await installedByPlayer();
        await firstLook();
        publish('1.1.0');
        clock.at += HOUR_MS;
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(pendingOf()).toMatchObject({ version: '1.1.0', automatic: true });
        clock.at += DAY_MS - 2 * HOUR_MS;
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        clock.at += 2 * HOUR_MS;
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    it('the minute timer alone never installs it: a check must name the same zip again', async () => {
        const { clock, installer, publish, firstLook } = await installedByPlayer();
        await firstLook();
        publish('1.1.0');
        await installer.checkForUpdates();
        clock.at += 3 * DAY_MS;
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.0.0');
    });

    it('another zip at the next check starts the wait again', async () => {
        const { clock, installer, publish, firstLook } = await installedByPlayer();
        await firstLook();
        publish('1.1.0');
        await installer.checkForUpdates();
        clock.at += DAY_MS + HOUR_MS;
        publish('1.1.1');
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        clock.at += DAY_MS + HOUR_MS;
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.1');
    });

    it('the same version republished as another zip starts the wait again', async () => {
        const { clock, installer, publish, firstLook } = await installedByPlayer();
        await firstLook();
        publish('1.1.0');
        await installer.checkForUpdates();
        clock.at += DAY_MS + HOUR_MS;
        publish('1.1.0', { games: ['demo-game', 'extra-game'] });
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
    });

    it('the Update button installs at once', async () => {
        const { installer, publish, firstLook, pendingOf } = await installedByPlayer();
        await firstLook();
        publish('1.1.0');
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        await installer.update('demo', pendingOf()?.sha256 ?? '');
        expect(versionOn()).toBe('1.1.0');
    });

    it('an update that asks for something new waits for the yes, whatever its age', async () => {
        const { clock, installer, publish, firstLook, pendingOf } = await installedByPlayer();
        await firstLook();
        const builds = [{ id: 'aaaa', name: 'game', kind: 'program' as const }];
        publish('1.1.0', { builds });
        await installer.checkForUpdates();
        clock.at += 5 * DAY_MS;
        await installer.checkForUpdates();
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(pendingOf()).toMatchObject({ automatic: false });
    });

    it('a game running holds it after the day; it installs when the game ends, with no new check', async () => {
        const { clock, rig, installer, publish, firstLook } = await installedByPlayer();
        await firstLook();
        publish('1.1.0');
        await installer.checkForUpdates();
        clock.at += DAY_MS + HOUR_MS;
        rig.s.world.running = ['demo-game'];
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        rig.requests.length = 0;
        rig.s.world.running = [];
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    it('a first-seen time ahead of the clock does not hold an update for years', async () => {
        const { clock, installer, publish, firstLook } = await installedByPlayer();
        clock.at = 100 * DAY_MS;
        await firstLook();
        publish('1.1.0');
        await installer.checkForUpdates();
        clock.at = 1000;
        await installer.checkForUpdates();
        clock.at += DAY_MS + HOUR_MS;
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
    });
});

describe('PLUGINS-98: the first check after the player’s own install takes the newest at once', () => {
    it('installs the newest at the first check, and the next update waits the day', async () => {
        const { clock, installer, publish } = await installedByPlayer();
        publish('1.1.0');
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
        /* an install by itself is not the player's own: the next one waits */
        publish('1.2.0');
        clock.at += HOUR_MS;
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    it('a check that failed does not use it up', async () => {
        const { rig, installer, publish } = await installedByPlayer();
        publish('1.1.0');
        rig.net.offline = true;
        await installer.checkForUpdates();
        rig.net.offline = false;
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    it('a check that found nothing newer uses it up', async () => {
        const { clock, installer, publish, firstLook } = await installedByPlayer();
        await firstLook();
        publish('1.1.0');
        clock.at += HOUR_MS;
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
    });

    it('removing the plugin forgets it, so a later install that is not the player’s own inherits none', async () => {
        const { installer } = await installedByPlayer();
        const held = () => fs.readFileSync(path.join(root, PLAYER_INSTALLS_FILE), 'utf8');
        expect(held()).toContain('demo');
        await installer.remove('demo');
        expect(held()).not.toContain('demo');
    });

    it('is kept in a file of its own: installed.json gains no key an older Mabel could refuse', async () => {
        const { installer, publish, firstLook } = await installedByPlayer();
        const keys = () => {
            const saved: { plugins: Record<string, object> } = JSON.parse(
                fs.readFileSync(path.join(root, STATE_FILE), 'utf8'),
            );
            return [Object.keys(saved), Object.keys(saved.plugins['demo'] ?? {})];
        };
        const before = keys();
        await firstLook();
        expect(keys()).toEqual(before);
        publish('1.1.0');
        await installer.checkForUpdates();
        expect(keys()).toEqual(before);
    });
});

/** Two index plugins the player installed, each with an update that has waited out its day. */
async function twoWaiting() {
    const clock = { at: 1000 };
    const pins = ['demo', 'other'].map(id => {
        const repo = `o/mabel-${id}`;
        const pin = pinFor(id);
        const entry: KnownEntry = { ...pin.entry, repo, url: releaseZipUrl(repo, id, '1.0.0') };
        return { id, repo, release: pin.release, entry };
    });
    const rig = firstStartRig(
        pins.map(p => ({ release: p.release, entry: p.entry })),
        () => clock.at,
    );
    const installer = rig.make();
    for (const p of pins) {
        rig.s.routes.set(p.entry.url, p.release.zip);
        await installer.installKnown(p.id, p.entry.sha256);
    }
    const publish = (version: string) => {
        for (const p of pins) {
            const release = makeRelease({ id: p.id, games: [`${p.id}-game`], version });
            rig.s.routes.set(latestManifestUrl(p.repo), JSON.stringify(release.published));
            rig.s.routes.set(releaseZipUrl(p.repo, p.id, version), release.zip);
        }
    };
    publish('1.0.0');
    await installer.checkForUpdates();
    publish('1.1.0');
    await installer.checkForUpdates();
    clock.at += DAY_MS + HOUR_MS;
    rig.s.world.running = ['demo-game', 'other-game'];
    await installer.checkForUpdates();
    rig.s.world.running = [];
    return { rig };
}

describe('PLUGINS-110: off means off', () => {
    let configDir = '';
    beforeEach(() => {
        configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-off-means-off-'));
    });
    afterEach(() => fs.rmSync(configDir, { recursive: true, force: true }));

    /* the installer reads the switch the way the daemon wires it: the saved config, live */
    const switchFrom = () =>
        pluginSwitchOn(
            { configDir, updatesStartOffFile: path.join(configDir, 'updates-start-off') },
            () => null,
        );

    /* an update that has waited out its day while its game ran, and then the game ends */
    async function waitedOut() {
        const { clock, rig, publish, firstLook } = await installedByPlayer();
        const installer = rig.make({ updatesOn: switchFrom() });
        await firstLook();
        publish('1.1.0');
        await installer.checkForUpdates();
        clock.at += DAY_MS + HOUR_MS;
        rig.s.world.running = ['demo-game'];
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        rig.s.world.running = [];
        const pendingOf = () =>
            installer.info('demo', path.join(root, 'plugins/demo'))?.update ?? null;
        return { installer, pendingOf, rig };
    }

    it('SETTINGS-908: a waiting update says it installs by itself only while the switch is on', async () => {
        const { pendingOf } = await waitedOut();
        expect(pendingOf()).toMatchObject({ automatic: true });
        savePluginUpdateChecks(configDir, false);
        expect(pendingOf()).toMatchObject({ automatic: false, waitingForGame: false });
    });

    it('the switch turned off while an update waits: the minute pass does not install it', async () => {
        const { installer } = await waitedOut();
        savePluginUpdateChecks(configDir, false);
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.0.0');
    });

    it('turned on again, the waited-out update installs at the next pass', async () => {
        const { installer } = await waitedOut();
        savePluginUpdateChecks(configDir, false);
        await installer.applyWaitingUpdates();
        savePluginUpdateChecks(configDir, true);
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    it('a check (Check now) with the switch off installs nothing by itself', async () => {
        const { installer } = await waitedOut();
        savePluginUpdateChecks(configDir, false);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
    });

    it('the switch turned off while the zip downloads: the plugin stays, as it is read again just before its swap', async () => {
        const { rig } = await waitedOut();
        const seen = rig.requests.length;
        const downloaded = () => rig.requests.slice(seen).some(url => url.endsWith('.zip'));
        const installer = rig.make({ updatesOn: () => switchFrom()() && !downloaded() });
        await installer.applyWaitingUpdates();
        expect(downloaded()).toBe(true);
        expect(versionOn()).toBe('1.0.0');
    });

    it('the switch turned off after the first plugin installed: the second stays, as it is read before each plugin', async () => {
        const { rig } = await twoWaiting();
        const reloads = rig.s.world.reloads;
        const seen = rig.requests.length;
        const oneDone = () => rig.s.world.reloads > reloads;
        const switched = rig.make({ updatesOn: () => !oneDone() });
        await switched.applyWaitingUpdates();
        /* the second one's zip is not even fetched */
        expect(rig.requests.slice(seen).filter(url => url.endsWith('.zip'))).toHaveLength(1);
        expect([versionOn('demo'), versionOn('other')].sort()).toEqual(['1.0.0', '1.1.0']);
    });

    it('an explicit press installs with the switch off', async () => {
        const { installer, pendingOf } = await waitedOut();
        savePluginUpdateChecks(configDir, false);
        await installer.update('demo', pendingOf()?.sha256 ?? '');
        expect(versionOn()).toBe('1.1.0');
    });
});
