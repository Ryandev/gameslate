import { createHash } from 'node:crypto';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { firstStartRig, pinFor } from '../testing/first-start-rig.js';
import { makeRelease, type ReleaseOptions } from '../testing/plugin-release.js';
import { root, versionOn } from '../testing/install-harness.js';
import { PluginInstaller } from './installer.js';
import { latestManifestUrl, releaseZipUrl, type KnownEntry } from './known-plugins.js';
import { readInstallState } from './install-state.js';
import { WITHDRAWN_NOTICE } from './withdrawn.js';

/*
 * Taking a release back (PLUGINS-99): the index lists withdrawn versions and zip hashes of a
 * plugin; an installed one is not loaded and is replaced by the pin, a check never offers one.
 */

const REPO = 'o/mabel-demo';
const shaOf = (zip: Buffer) => createHash('sha256').update(zip).digest('hex');
/* `root` is a new folder for each test, so the found plugin is made when asked */
const found = () => ({
    manifest: { id: 'demo', version: versionOn() ?? '' },
    dir: path.join(root, 'plugins', 'demo'),
});

interface Withdrawn {
    versions: string[];
    sha256: string[];
}

/** `version` installed as an index install, then an index that pins `pinAt` and withdraws what
 * `withdrawn` says of the installed zip's hash. */
async function installedThenWithdrawn(
    version: string,
    pinAt: ReleaseOptions,
    withdrawn: (installedSha: string) => Withdrawn,
    installOpts: ReleaseOptions = {},
) {
    const first = pinFor('demo', { version, ...installOpts });
    const rig = firstStartRig([first]);
    await rig.make().installKnown('demo', first.entry.sha256);
    const pin = pinFor('demo', pinAt);
    const entry: KnownEntry = { ...pin.entry, withdrawn: withdrawn(first.entry.sha256) };
    rig.s.routes.set(entry.url, pin.release.zip);
    rig.s.net.requests.length = 0;
    const installer = new PluginInstaller({ ...rig.s.options(), known: [entry] });
    return { rig, requests: rig.s.net.requests, installer, pin };
}

describe('PLUGINS-99: a withdrawn version is not loaded and is replaced by the pin', () => {
    it('a withdrawn version is refused by the loader’s question, and a lower pin replaces it', async () => {
        const { requests, installer, pin } = await installedThenWithdrawn(
            '9.0.0',
            { version: '1.0.0' },
            () => ({ versions: ['9.0.0'], sha256: [] }),
        );
        expect(versionOn()).toBe('9.0.0');
        expect(installer.isWithdrawn(found())).toBe(true);
        await installer.replaceWithdrawn();
        expect(versionOn()).toBe('1.0.0');
        expect(installer.isWithdrawn(found())).toBe(false);
        /* the pin's own zip on GitHub and nothing else */
        expect(requests).toEqual([pin.entry.url]);
        expect(readInstallState(root).plugins['demo']).toMatchObject({
            kind: 'index',
            version: '1.0.0',
            sha256: pin.entry.sha256,
        });
    });

    it('a withdrawn zip hash of the same version is replaced by the pin of that version', async () => {
        const { installer, pin } = await installedThenWithdrawn(
            '1.0.0',
            { version: '1.0.0' },
            sha => ({ versions: [], sha256: [sha] }),
            { live: '/* a different build */\n' },
        );
        expect(installer.isWithdrawn(found())).toBe(true);
        await installer.replaceWithdrawn();
        expect(installer.isWithdrawn(found())).toBe(false);
        expect(readInstallState(root).plugins['demo']?.sha256).toBe(pin.entry.sha256);
    });

    it('with nothing of it withdrawn nothing is asked and nothing changes', async () => {
        const { requests, installer } = await installedThenWithdrawn(
            '9.0.0',
            { version: '1.0.0' },
            () => ({ versions: ['8.0.0'], sha256: ['f'.repeat(64)] }),
        );
        expect(installer.isWithdrawn(found())).toBe(false);
        await installer.replaceWithdrawn();
        expect(requests).toEqual([]);
        expect(versionOn()).toBe('9.0.0');
    });

    it('with no network the plugin stays unloaded and says so in the core’s words', async () => {
        const { rig, installer, pin } = await installedThenWithdrawn(
            '9.0.0',
            { version: '1.0.0' },
            () => ({ versions: ['9.0.0'], sha256: [] }),
        );
        rig.s.routes.delete(pin.entry.url);
        await installer.replaceWithdrawn();
        expect(installer.isWithdrawn(found())).toBe(true);
        expect(readInstallState(root).plugins['demo']?.checkError).toBe(WITHDRAWN_NOTICE);
        rig.s.routes.set(pin.entry.url, pin.release.zip);
        await installer.replaceWithdrawn();
        expect(installer.isWithdrawn(found())).toBe(false);
        expect(readInstallState(root).plugins['demo']?.checkError).toBeNull();
    });

    it('the daily check replaces it before it asks about a newer one', async () => {
        const { rig, requests, installer, pin } = await installedThenWithdrawn(
            '9.0.0',
            { version: '1.0.0' },
            () => ({ versions: ['9.0.0'], sha256: [] }),
        );
        rig.s.routes.set(latestManifestUrl(REPO), JSON.stringify(pin.release.published));
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(requests[0]).toBe(pin.entry.url);
        expect(requests.every(url => url.startsWith('https://github.com/'))).toBe(true);
    });
});

describe('PLUGINS-99: a check never offers a withdrawn version or hash', () => {
    async function checking(withdrawn: (zipSha: string) => Withdrawn) {
        const pin = pinFor('demo', { version: '1.0.0' });
        const release = makeRelease({ id: 'demo', games: ['demo-game'], version: '1.1.0' });
        const rig = firstStartRig([pin]);
        await rig.make().installKnown('demo', pin.entry.sha256);
        const entry: KnownEntry = { ...pin.entry, withdrawn: withdrawn(shaOf(release.zip)) };
        const installer = new PluginInstaller({ ...rig.s.options(), known: [entry] });
        rig.s.net.requests.length = 0;
        rig.s.routes.set(latestManifestUrl(REPO), JSON.stringify(release.published));
        rig.s.routes.set(releaseZipUrl(REPO, 'demo', '1.1.0'), release.zip);
        return { requests: rig.s.net.requests, installer };
    }

    it('a withdrawn version is not offered, and its zip is not fetched', async () => {
        const { requests, installer } = await checking(() => ({ versions: ['1.1.0'], sha256: [] }));
        await installer.checkForUpdates();
        expect(requests).toEqual([latestManifestUrl(REPO)]);
        expect(versionOn()).toBe('1.0.0');
        expect(installer.info('demo', found().dir)?.update).toBeNull();
    });

    it('a withdrawn zip hash is not offered either', async () => {
        const { requests, installer } = await checking(sha => ({ versions: [], sha256: [sha] }));
        await installer.checkForUpdates();
        expect(requests).toEqual([latestManifestUrl(REPO)]);
        expect(versionOn()).toBe('1.0.0');
    });

    it('the same check installs the version when it is not withdrawn', async () => {
        const { installer } = await checking(() => ({ versions: ['1.2.0'], sha256: [] }));
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
    });
});
