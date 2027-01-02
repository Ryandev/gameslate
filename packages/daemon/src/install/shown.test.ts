import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PluginManifestSchema, type PluginManifest } from '@mabelguide/sdk';
import { firstStartRig, pinFor } from '../testing/first-start-rig.js';
import { installLatest, LATEST, root, setup, versionOn } from '../testing/install-harness.js';
import { makeRelease } from '../testing/plugin-release.js';
import { readInstallState, STATE_FILE } from './install-state.js';
import { latestManifestUrl } from './known-plugins.js';

/*
 * What is installed is what was shown (PLUGINS-112): the address is read again when the player
 * presses Install or Update, and anything that differs from the card is refused.
 */

const CHANGED = /^the plugin changed since you looked at it: look it up again$/;
const OTHER = 'https://plugins.example.com/demo/manifest.json';
const nothingInstalled = () => expect(fs.existsSync(path.join(root, 'plugins/demo'))).toBe(false);

type Change = (manifest: PluginManifest) => unknown;
const games = (manifest: PluginManifest, over: object) => ({
    ...manifest,
    games: manifest.games.map(game => ({ ...game, ...over })),
});
const DOWNLOAD = {
    id: 'more',
    url: 'https://files.example.com/more.bin',
    sha256: 'd'.repeat(64),
};
/* each keeps the zip's own hash: the manifest alone is another one */
const CHANGES: Array<[string, Change]> = [
    ['its id', manifest => ({ ...manifest, id: 'other' })],
    ['its name', manifest => ({ ...manifest, name: 'Another name' })],
    ['its version', manifest => ({ ...manifest, version: '1.0.1' })],
    ["a game's title", manifest => games(manifest, { title: 'Another game' })],
    [
        'a build it reads',
        manifest => games(manifest, { builds: [{ id: 'bbbb', name: 'x.exe', kind: 'program' }] }),
    ],
    [
        'a folder it reads',
        manifest =>
            games(manifest, {
                inputs: [{ label: 'Files', folders: ['~/Games/Demo', '~/Games/More'] }],
            }),
    ],
    ['a download', manifest => games(manifest, { downloads: [DOWNLOAD] })],
    ['a field no card draws', manifest => ({ ...manifest, testedWith: ['1.2.3'] })],
];

/* the manifest's text a fake address serves */
function manifestAt(site: ReturnType<typeof setup>, url: string): string {
    const served = site.routes.get(url);
    if (typeof served !== 'string') throw new Error(`no manifest at ${url}`);
    return served;
}

/* the address answers `served` from now on, its zip's hash as before */
function serveAt(site: ReturnType<typeof setup>, url: string, change: Change) {
    const served = PluginManifestSchema.parse(JSON.parse(manifestAt(site, url)));
    site.routes.set(url, JSON.stringify(change(served)));
}

describe('PLUGINS-112: Install installs what the card showed', () => {
    it.each(CHANGES)('PLUGINS-112: refuses when %s is another one now', async (_, change) => {
        const site = setup();
        site.latest({ folders: ['~/Games/Demo'] });
        const installer = site.make();
        const { shown } = await installer.preview(LATEST);
        serveAt(site, LATEST, change);
        /* the changed manifest is one Mabel reads, so the refusal is about the change */
        expect((await installer.preview(LATEST)).shown).not.toBe(shown);
        site.net.requests.length = 0;
        await expect(installer.install(LATEST, shown)).rejects.toThrow(CHANGED);
        /* refused before the zip is asked for */
        expect(site.net.requests).toEqual([LATEST]);
        nothingInstalled();
    });

    it('PLUGINS-112: refuses when the zip is at another address now', async () => {
        const site = setup();
        site.latest();
        const installer = site.make();
        const { shown } = await installer.preview(LATEST);
        serveAt(site, LATEST, manifest => ({
            ...manifest,
            bundle: { ...manifest.bundle, url: 'https://else.example/z.zip' },
        }));
        await expect(installer.install(LATEST, shown)).rejects.toThrow(CHANGED);
        nothingInstalled();
    });

    it('PLUGINS-112: refuses a request that says nothing of what was shown', async () => {
        const site = setup();
        site.latest();
        const installer = site.make();
        await expect(installer.install(LATEST, undefined)).rejects.toThrow(CHANGED);
        nothingInstalled();
    });

    it('PLUGINS-112: a plain zip is refused once its .sha256 file is gone, or the zip is another', async () => {
        const site = setup();
        const url = 'https://example.com/demo.zip';
        const release = makeRelease();
        site.routes.set(url, release.zip);
        site.routes.set(`${url}.sha256`, `${release.published.bundle?.sha256}  demo.zip`);
        const installer = site.make();
        const { shown } = await installer.preview(url);
        site.routes.delete(`${url}.sha256`);
        await expect(installer.install(url, shown)).rejects.toThrow(CHANGED);
        site.routes.set(url, makeRelease({ version: '1.0.1' }).zip);
        await expect(installer.install(url, shown)).rejects.toThrow(CHANGED);
        nothingInstalled();
    });

    it('PLUGINS-112: a card left open is refused once another device added the plugin from elsewhere', async () => {
        const site = setup();
        const release = site.latest();
        site.routes.set(OTHER, manifestAt(site, LATEST));
        const installer = site.make();
        const open = await installer.preview(LATEST);
        await installer.install(OTHER, (await installer.preview(OTHER)).shown);
        await expect(installer.install(LATEST, open.shown)).rejects.toThrow(CHANGED);
        expect(readInstallState(root).plugins['demo']?.url).toBe(OTHER);
        /* looked up again, the card names both, and its Install goes through */
        const { preview, fetches, shown } = await installer.previewAddress(LATEST);
        expect(preview.version).toBe(release.manifest.version);
        expect(fetches.replacesUrl).toBe(OTHER);
        await installer.install(LATEST, shown);
        expect(readInstallState(root).plugins['demo']?.url).toBe(LATEST);
    });

    it('PLUGINS-112: one of ours, by its address or its own card, is refused once a copy from elsewhere is here', async () => {
        const pin = pinFor('demo');
        const { s: site, make } = firstStartRig([pin]);
        const ours = 'https://github.com/o/mabel-demo';
        const release = makeRelease({ id: 'demo', version: '2.0.0' });
        site.routes.set(
            OTHER,
            JSON.stringify({
                ...release.published,
                bundle: { ...release.published.bundle, url: 'https://plugins.example.com/z.zip' },
            }),
        );
        site.routes.set('https://plugins.example.com/z.zip', release.zip);
        const installer = make();
        const open = await installer.preview(ours);
        await expect(installer.install(ours, undefined)).rejects.toThrow(CHANGED);
        await installer.install(OTHER, (await installer.preview(OTHER)).shown);
        await expect(installer.install(ours, open.shown)).rejects.toThrow(CHANGED);
        await expect(installer.installKnown('demo', pin.entry.sha256)).rejects.toThrow(
            /already installed/,
        );
        expect(versionOn()).toBe('2.0.0');
    });
});

describe('PLUGINS-104: a copy with no address recorded is said to have none', () => {
    it('PLUGINS-104: one that came with Mabel', async () => {
        const site = setup({ others: [makeRelease().manifest] });
        site.latest({ version: '1.1.0' });
        const { fetches } = await site.make().previewAddress(LATEST);
        expect(fetches).toMatchObject({ replacesUrl: null, replacesNoAddress: 'built-in' });
    });

    it('PLUGINS-104: one kept with no record; an install with a record names its address instead', async () => {
        const site = setup();
        await installLatest(site);
        site.routes.set(OTHER, manifestAt(site, LATEST));
        const recorded = (await site.make().previewAddress(OTHER)).fetches;
        expect(recorded).toMatchObject({ replacesUrl: LATEST, replacesNoAddress: null });
        /* as an older install left it: the folder without its record */
        fs.rmSync(path.join(root, STATE_FILE));
        const kept = (await site.make().previewAddress(OTHER)).fetches;
        expect(kept).toMatchObject({ replacesUrl: null, replacesNoAddress: 'unknown' });
    });

    it('PLUGINS-104: nothing is said where no copy is here, or the address is the same', async () => {
        const site = setup();
        site.latest();
        const none = { replacesUrl: null, replacesNoAddress: null };
        expect((await site.make().previewAddress(LATEST)).fetches).toMatchObject(none);
        const installer = await installLatest(site);
        expect((await installer.previewAddress(LATEST)).fetches).toMatchObject(none);
    });
});

describe('PLUGINS-112: Update installs what its card showed', () => {
    const cardOf = (installer: ReturnType<ReturnType<typeof setup>['make']>) =>
        installer.info('demo', path.join(root, 'plugins/demo'))?.update;

    async function waiting() {
        const site = setup();
        const folders = ['~/Games/Demo'];
        const installer = await installLatest(site, { folders });
        await installer.setAutoUpdate('demo', false);
        site.latest({ version: '1.1.0', folders });
        await installer.checkForUpdates();
        return { site, installer };
    }

    it('PLUGINS-112: refuses when a later check read more under the same zip hash', async () => {
        const { site, installer } = await waiting();
        const open = cardOf(installer);
        expect(open?.wants).toEqual([]);
        serveAt(site, LATEST, manifest => games(manifest, { downloads: [DOWNLOAD] }));
        await installer.checkForUpdates();
        const now = cardOf(installer);
        expect(now?.sha256).toBe(open?.sha256);
        expect(now?.wants).toHaveLength(1);
        site.net.requests.length = 0;
        await expect(installer.update('demo', open?.shown)).rejects.toThrow(
            /changed since you looked at it/,
        );
        expect(site.net.requests).toEqual([]);
        expect(versionOn()).toBe('1.0.0');
    });

    it('PLUGINS-112: refuses a request that says nothing of what was shown', async () => {
        const { installer } = await waiting();
        await expect(installer.update('demo', undefined)).rejects.toThrow(
            /changed since you looked at it/,
        );
        expect(versionOn()).toBe('1.0.0');
    });

    it('PLUGINS-112: a card still true after another check and a restart goes through', async () => {
        const { site, installer } = await waiting();
        const open = cardOf(installer);
        await installer.checkForUpdates();
        await site.make().update('demo', open?.shown);
        expect(versionOn()).toBe('1.1.0');
    });
});

it('PLUGINS-112: the address of one of ours shows the same card twice, so its Install goes through', async () => {
    const pin = pinFor('demo');
    const installer = firstStartRig([pin]).make();
    const link = latestManifestUrl('o/mabel-demo');
    /* the card of the short address, installed by the link the page sends back */
    const { shown, url } = await installer.preview('https://github.com/o/mabel-demo');
    expect(url).toBe(link);
    await installer.install(url, shown);
    expect(readInstallState(root).plugins['demo']?.kind).toBe('index');
});
