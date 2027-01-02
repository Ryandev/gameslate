import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASE, installLatest, LATEST, root, setup, versionOn } from '../testing/install-harness.js';
import { makeRelease, type FakeRoute } from '../testing/plugin-release.js';
import { readInstallState, writeInstallState } from './install-state.js';

/*
 * An update keeps to the hosts its link promised (PLUGINS-104): a plugin added by a github.com link
 * has its manifest and its zip from GitHub's hosts only, redirects included.
 */

const ELSEWHERE = 'https://files.example.com';
const ZIP = `${BASE}/download/v1.1.0/demo-1.1.0.zip`;

type Site = ReturnType<typeof setup>;
const infoOf = (installer: ReturnType<Site['make']>) =>
    installer.info('demo', path.join(root, 'plugins/demo'));

/* installed by its github.com link, with 1.1.0 published there, its update waiting for a press */
async function published() {
    const site = setup();
    const installer = await installLatest(site);
    await installer.setAutoUpdate('demo', false);
    const release = site.latest({ version: '1.1.0' });
    return { site, installer, release };
}
const elsewhere = (site: Site) =>
    site.net.requests.filter(url => !url.startsWith('https://github.com/'));
/* the file a github.com address serves, moved to another host behind a redirect */
function moveAway(site: Site, url: string) {
    const body: FakeRoute | undefined = site.routes.get(url);
    if (body === undefined) throw new Error(`nothing at ${url}`);
    site.routes.set(`${ELSEWHERE}/moved`, body);
    site.routes.set(url, { location: `${ELSEWHERE}/moved` });
}
function manifestNaming(site: Site, link: string, zipUrl: string) {
    const release = makeRelease({ version: '1.1.0' });
    const bundle = { ...release.published.bundle, url: zipUrl };
    site.routes.set(link, JSON.stringify({ ...release.published, bundle }));
    site.routes.set(zipUrl, release.zip);
}

describe('PLUGINS-104: an update of a plugin added by its github.com link', () => {
    it('PLUGINS-104: a manifest on another host is refused at the check, and not asked for', async () => {
        const { site, installer } = await published();
        moveAway(site, LATEST);
        expect((await installer.checkForUpdates()).failure).toBe('unreadable');
        expect(infoOf(installer)).toMatchObject({
            update: null,
            checkError: expect.stringContaining('files.example.com, which is refused'),
        });
        expect(elsewhere(site)).toEqual([]);
    });

    it('PLUGINS-104: a manifest naming a zip on another host is refused at the check', async () => {
        const { site, installer } = await published();
        manifestNaming(site, LATEST, `${ELSEWHERE}/demo.zip`);
        expect((await installer.checkForUpdates()).failure).toBe('unreadable');
        expect(infoOf(installer)).toMatchObject({
            update: null,
            checkError: expect.stringContaining('files.example.com is refused'),
        });
        expect(elsewhere(site)).toEqual([]);
    });

    it('PLUGINS-104: a zip sent on to another host is refused at the install, and not asked for', async () => {
        const { site, installer } = await published();
        await installer.checkForUpdates();
        moveAway(site, ZIP);
        await expect(installer.update('demo', infoOf(installer)?.update?.shown)).rejects.toThrow(
            /files\.example\.com, which is refused/,
        );
        expect(elsewhere(site)).toEqual([]);
        expect(versionOn()).toBe('1.0.0');
    });

    it('PLUGINS-104: a waiting update that names another host, as an older Mabel saved it, is refused at the install', async () => {
        const { site, installer, release } = await published();
        await installer.checkForUpdates();
        const saved = readInstallState(root);
        const demo = saved.plugins['demo'];
        if (!demo?.pending) throw new Error('no update waiting');
        demo.pending.bundle.url = `${ELSEWHERE}/demo.zip`;
        writeInstallState(root, saved);
        site.routes.set(`${ELSEWHERE}/demo.zip`, release.zip);
        const later = site.make();
        await expect(later.update('demo', infoOf(later)?.update?.shown)).rejects.toThrow(
            /files\.example\.com is refused/,
        );
        expect(elsewhere(site)).toEqual([]);
        expect(versionOn()).toBe('1.0.0');
    });

    it("PLUGINS-104: GitHub's own file hosts are still followed", async () => {
        const { site, installer } = await published();
        const cdn = 'https://release-assets.githubusercontent.com/demo.zip';
        const zip = site.routes.get(ZIP);
        if (zip === undefined) throw new Error('no zip');
        site.routes.set(cdn, zip);
        site.routes.set(ZIP, { location: cdn });
        await installer.checkForUpdates();
        await installer.update('demo', infoOf(installer)?.update?.shown);
        expect(versionOn()).toBe('1.1.0');
    });
});

it('PLUGINS-104: a link that is not on GitHub updates from another host, as before', async () => {
    const site = setup();
    const link = 'https://plugins.example.net/demo/manifest.json';
    const first = makeRelease();
    const zipUrl = `${ELSEWHERE}/demo-1.0.0.zip`;
    const bundle = { ...first.published.bundle, url: zipUrl };
    site.routes.set(link, JSON.stringify({ ...first.published, bundle }));
    site.routes.set(zipUrl, first.zip);
    const installer = site.make();
    await installer.install(link, (await installer.preview(link)).shown);
    await installer.setAutoUpdate('demo', false);
    manifestNaming(site, link, `${ELSEWHERE}/demo-1.1.0.zip`);
    await installer.checkForUpdates();
    await installer.update('demo', infoOf(installer)?.update?.shown);
    expect(versionOn()).toBe('1.1.0');
});
