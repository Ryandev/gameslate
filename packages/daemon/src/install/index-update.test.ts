import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstStartRig, pinFor } from '../testing/first-start-rig.js';
import { makeRelease, type ReleaseOptions } from '../testing/plugin-release.js';
import { root, versionOn } from '../testing/install-harness.js';
import { PluginInstaller } from './installer.js';
import { CHECK_FAILURE_SENTENCES } from './update-check.js';
import { readInstallState, STATE_FILE } from './install-state.js';
import { latestManifestUrl, releaseZipUrl, type KnownEntry } from './known-plugins.js';
import { readUpdateState, UPDATE_STATE_FILE, writeUpdateState } from './update-state.js';
import { schedulePluginUpdates } from './update-timers.js';

/*
 * An index plugin updates from a link the core makes (PLUGINS-97, 98, 100): the installer's own
 * check, and the daily timer over it.
 */

afterEach(() => vi.useRealTimers());

const REPOS = ['o/mabel-demo', 'mabelguide/mabelguide-n64', 'a.b/c-d_e'];

/** An index plugin of `repo` installed from its pin, and a network that serves what the test sets. */
async function installedFrom(repo: string, o: ReleaseOptions = {}) {
    const pin = pinFor('demo', o);
    const entry: KnownEntry = { ...pin.entry, repo, url: releaseZipUrl(repo, 'demo', '1.0.0') };
    const rig = firstStartRig([{ release: pin.release, entry }]);
    rig.s.routes.set(entry.url, pin.release.zip);
    const installer = rig.make();
    await installer.installKnown('demo', entry.sha256);
    rig.requests.length = 0;
    /* a newer release of the plugin, at the link and zip address the core makes */
    const publish = (
        version: string,
        more: ReleaseOptions = {},
        published?: (m: object) => object,
    ) => {
        const release = makeRelease({ id: 'demo', games: ['demo-game'], version, ...more });
        const manifest = published ? published(release.published) : release.published;
        rig.s.routes.set(latestManifestUrl(repo), JSON.stringify(manifest));
        rig.s.routes.set(releaseZipUrl(repo, 'demo', version), release.zip);
        return release;
    };
    return { rig, installer, publish, entry };
}

const infoOf = (installer: PluginInstaller) =>
    installer.info('demo', path.join(root, 'plugins/demo'));

describe('PLUGINS-97: an index plugin’s link is made by the core', () => {
    it.each(REPOS)(
        '%s: asks its manifest link and its zip address, made from the index',
        async repo => {
            const { rig, installer, publish } = await installedFrom(repo);
            publish('1.1.0');
            await installer.checkForUpdates();
            expect(rig.requests).toEqual([
                latestManifestUrl(repo),
                releaseZipUrl(repo, 'demo', '1.1.0'),
            ]);
            expect(versionOn()).toBe('1.1.0');
            /* still the core's own record */
            expect(readInstallState(root).plugins['demo']?.kind).toBe('index');
        },
    );

    it('never stores the manifest link', async () => {
        const { installer, publish } = await installedFrom('o/mabel-demo');
        publish('1.1.0');
        await installer.checkForUpdates();
        expect(fs.readFileSync(path.join(root, STATE_FILE), 'utf8')).not.toContain(
            'latest/download',
        );
    });

    it.each(['https://evil.example/demo-1.1.0.zip', 'demo-1.1.0.zip'])(
        'never reads the zip address from the manifest (%s)',
        async named => {
            const { rig, installer, publish } = await installedFrom('o/mabel-demo');
            publish('1.1.0', {}, m => ({
                ...m,
                bundle: { ...(m as { bundle: object }).bundle, url: named },
            }));
            await installer.checkForUpdates();
            expect(rig.requests).toEqual([
                latestManifestUrl('o/mabel-demo'),
                releaseZipUrl('o/mabel-demo', 'demo', '1.1.0'),
            ]);
            expect(versionOn()).toBe('1.1.0');
        },
    );

    it('a manifest that names another plugin is refused, says so, and installs nothing', async () => {
        const { rig, installer, publish } = await installedFrom('o/mabel-demo');
        publish('1.1.0', { id: 'other', games: ['other-game'] });
        const outcome = await installer.checkForUpdates();
        expect(outcome).toEqual({ checked: 1, failure: 'wrong-plugin' });
        expect(infoOf(installer)?.checkError).toBe(CHECK_FAILURE_SENTENCES['wrong-plugin']);
        expect(versionOn()).toBe('1.0.0');
        expect(rig.requests).toEqual([latestManifestUrl('o/mabel-demo')]);
    });

    it('a redirect of the manifest off GitHub’s hosts is refused and not followed', async () => {
        const { rig, installer } = await installedFrom('o/mabel-demo');
        rig.s.routes.set(latestManifestUrl('o/mabel-demo'), {
            location: 'https://evil.example/manifest.json',
        });
        rig.s.routes.set('https://evil.example/manifest.json', '{}');
        const outcome = await installer.checkForUpdates();
        expect(outcome.failure).toBe('unreadable');
        expect(infoOf(installer)?.checkError).toBe(CHECK_FAILURE_SENTENCES.unreadable);
        expect(rig.requests).toEqual([latestManifestUrl('o/mabel-demo')]);
        expect(versionOn()).toBe('1.0.0');
    });

    it('a redirect of the zip off GitHub’s hosts is refused and the working version stays', async () => {
        const { rig, installer, publish } = await installedFrom('o/mabel-demo');
        const release = publish('1.1.0');
        rig.s.routes.set(releaseZipUrl('o/mabel-demo', 'demo', '1.1.0'), {
            location: 'https://evil.example/demo.zip',
        });
        rig.s.routes.set('https://evil.example/demo.zip', release.zip);
        await installer.checkForUpdates();
        expect(rig.requests).not.toContain('https://evil.example/demo.zip');
        expect(versionOn()).toBe('1.0.0');
        expect(infoOf(installer)?.checkError).toMatch(/refused/);
    });

    it('a link that serves a zip has its sidecar fetched on GitHub only, and is refused', async () => {
        const { rig, installer, publish } = await installedFrom('o/mabel-demo');
        const release = publish('1.1.0');
        const link = latestManifestUrl('o/mabel-demo');
        rig.s.routes.set(link, release.zip);
        rig.s.routes.set(`${link}.sha256`, { location: 'https://evil.example/x.sha256' });
        rig.s.routes.set('https://evil.example/x.sha256', 'a'.repeat(64));
        const outcome = await installer.checkForUpdates();
        expect(outcome.failure).toBe('unreadable');
        expect(rig.requests).not.toContain('https://evil.example/x.sha256');
    });

    it('PLUGINS-100: the cog opening asks no index plugin; the daily check does', async () => {
        const { rig, installer, publish } = await installedFrom('o/mabel-demo');
        publish('1.1.0');
        const cog = await installer.checkForUpdates({ indexPlugins: false });
        expect(cog).toEqual({ checked: 0, failure: null });
        expect(rig.requests).toEqual([]);
        expect(versionOn()).toBe('1.0.0');
        await installer.checkForUpdates();
        expect(rig.requests).toContain(latestManifestUrl('o/mabel-demo'));
    });

    it('the autoUpdate false saved with an index install is not a choice: a newer version installs itself', async () => {
        const { installer, publish } = await installedFrom('o/mabel-demo');
        expect(readInstallState(root).plugins['demo']?.autoUpdate).toBe(false);
        publish('1.1.0');
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
        expect(readInstallState(root).plugins['demo']).toMatchObject({
            kind: 'index',
            url: releaseZipUrl('o/mabel-demo', 'demo', '1.1.0'),
        });
    });

    it('an index plugin the index no longer holds has no link to make: nothing is asked', async () => {
        const { rig } = await installedFrom('o/mabel-demo');
        const again = new PluginInstaller({ ...rig.s.options(), known: [] });
        rig.s.net.requests.length = 0;
        expect(await again.checkForUpdates()).toEqual({ checked: 0, failure: null });
        expect(rig.s.net.requests).toEqual([]);
    });
});

describe('PLUGINS-98: the index is the floor', () => {
    it('never installs a version lower than the one installed', async () => {
        const { installer, publish } = await installedFrom('o/mabel-demo', { version: '1.0.0' });
        publish('0.9.0');
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(infoOf(installer)?.update).toBeNull();
        /* and the same version is not newer either */
        publish('1.0.0');
        await installer.checkForUpdates();
        expect(infoOf(installer)?.update).toBeNull();
    });

    it('a failed check leaves what is installed working, and the card still offers the pin', async () => {
        const { rig, installer } = await installedFrom('o/mabel-demo');
        rig.net.offline = true;
        const outcome = await installer.checkForUpdates();
        expect(outcome).toEqual({ checked: 1, failure: 'unreachable' });
        expect(versionOn()).toBe('1.0.0');
        expect(infoOf(installer)?.update).toBeNull();
        expect(readInstallState(root).plugins['demo']?.kind).toBe('index');
    });

    it('a newer version that asks for a new permission waits for the player’s yes', async () => {
        const builds = [{ id: 'aaaa', name: 'game', kind: 'program' as const }];
        const { installer, publish } = await installedFrom('o/mabel-demo', { builds });
        publish('1.1.0', { games: ['demo-game', 'new-game'], builds });
        await installer.checkForUpdates();
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.0.0');
        const update = infoOf(installer)?.update;
        expect(update).toMatchObject({ version: '1.1.0', automatic: false });
        await installer.update('demo', update?.sha256 ?? '');
        expect(versionOn()).toBe('1.1.0');
    });

    it('waits while a game of the plugin runs, then installs', async () => {
        const { rig, installer, publish } = await installedFrom('o/mabel-demo');
        publish('1.1.0');
        rig.s.world.running = ['demo-game'];
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        rig.s.world.running = [];
        await installer.applyWaitingUpdates();
        expect(versionOn()).toBe('1.1.0');
    });
});

describe('the daily check: the daily timer over the real installer', () => {
    it('checks once a minute after the start, installs, and saves the record beside installed.json', async () => {
        const { rig, installer, publish } = await installedFrom('o/mabel-demo');
        const savedKeys = () => {
            const state = readInstallState(root);
            return [Object.keys(state), Object.keys(state.plugins['demo'] ?? {})];
        };
        const keysBefore = savedKeys();
        vi.useFakeTimers({ now: 3 * 24 * 60 * 60 * 1000 });
        publish('1.1.0');
        const timers = schedulePluginUpdates({
            installer,
            testerBuild: false,
            checksOn: () => true,
            record: {
                read: () => readUpdateState(root),
                write: state => writeUpdateState(root, state),
            },
        });
        await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
        for (const t of timers) clearTimeout(t);
        expect(versionOn()).toBe('1.1.0');
        expect(rig.requests).toContain(latestManifestUrl('o/mabel-demo'));
        const record = readUpdateState(root);
        expect(record.lastFailure).toBeNull();
        expect(record.lastSuccessAt).toBe(record.lastCheckAt);
        expect(fs.existsSync(path.join(root, UPDATE_STATE_FILE))).toBe(true);
        /* installed.json keeps its keys: no field of the record went into it */
        expect(savedKeys()).toEqual(keysBefore);
    });

    it('with the switch off nothing is asked', async () => {
        const { rig, installer, publish } = await installedFrom('o/mabel-demo');
        publish('1.1.0');
        vi.useFakeTimers();
        const timers = schedulePluginUpdates({
            installer,
            testerBuild: false,
            checksOn: () => false,
            record: {
                read: () => readUpdateState(root),
                write: state => writeUpdateState(root, state),
            },
        });
        await vi.advanceTimersByTimeAsync(3 * 24 * 60 * 60 * 1000);
        for (const t of timers) clearTimeout(t);
        expect(rig.requests).toEqual([]);
        expect(versionOn()).toBe('1.0.0');
        expect(fs.existsSync(path.join(root, UPDATE_STATE_FILE))).toBe(false);
    });
});
