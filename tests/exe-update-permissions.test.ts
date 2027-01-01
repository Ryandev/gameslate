import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
    addedPermissions,
    fileGrantPermissions,
    pluginFileGrants,
    pluginPermissions,
    type GameBuild,
    type PluginManifest,
    type PluginPermission,
    type PluginView,
} from '@mabelguide/sdk';
import { readPluginManifest } from '@mabelguide/sdk/host';
import { osFor, startGivenOs } from '@mabelguide/sources';
import { FileGrants } from '../packages/daemon/src/plugins/file-grants.js';
import { PluginInstaller } from '../packages/daemon/src/install/installer.js';
import { pinAhead, type KnownEntry } from '../packages/daemon/src/install/known-plugins.js';
import { PERMISSION_CONTEXT } from '../packages/daemon/src/config/build-pins.js';
import {
    fakeFetch,
    makeRelease,
    serve,
    type FakeRoute,
} from '../packages/daemon/src/testing/plugin-release.js';
import { stateOf } from '../packages/web/src/settings/plugin-state.js';
import { needsOf } from '../packages/web/src/settings/settings-needs.js';

/* SETTINGS-650 to 654, through the real callers: the installer's own answer (what installs itself,
 * what the Plugins list is told), the Plugins list's and Settings' words made from that answer,
 * an index pin (a Mabel update's own ask went with UPDATES-14, PLUGINS-71). The OS is the injected layer, never the real one. */

/* what a plugin may do, its file grants one a line: what the player accepted when it was installed */
const permissionsOf = (manifest: PluginManifest): PluginPermission[] => [
    ...pluginPermissions(manifest, PERMISSION_CONTEXT),
    ...fileGrantPermissions(pluginFileGrants(manifest)),
];

const linuxOs = osFor('linux');
let windows = false;
beforeAll(() => {
    startGivenOs({
        ...linuxOs,
        get network() {
            return { ...linuxOs.network, findsRunningGames: windows };
        },
    });
});

const BASE = 'https://github.com/o/mabel-demo/releases';
const LATEST = `${BASE}/latest/download/manifest.json`;
const LINUX: GameBuild = { id: 'lin', name: 'game', kind: 'program' };
const EXE: GameBuild = { id: 'exe', name: 'game.exe', kind: 'program' };
const OTHER_LINUX: GameBuild = { id: 'lin2', name: 'game2', kind: 'program' };
const IMAGE: GameBuild = { id: 'img', name: 'game.z64', kind: 'image', sha1: 'b'.repeat(40) };

let root = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-exe-update-'));
});
afterEach(() => {
    windows = false;
    fs.rmSync(root, { recursive: true, force: true });
});

function installerOver(routes: Map<string, FakeRoute>) {
    const pluginsDir = path.join(root, 'plugins');
    const net = fakeFetch(routes);
    const loaded = () =>
        fs.existsSync(pluginsDir)
            ? fs.readdirSync(pluginsDir).flatMap(name => {
                  const read = readPluginManifest(path.join(pluginsDir, name));
                  return 'manifest' in read
                      ? [{ manifest: read.manifest, dir: path.join(pluginsDir, name) }]
                      : [];
              })
            : [];
    return new PluginInstaller({
        root,
        fetch: net.fetch,
        now: () => 1000,
        inspect: () => null,
        loaded,
        isRunning: () => false,
        reload: () => Promise.resolve(),
        fileGrants: new FileGrants(path.join(root, 'config'), () => {}),
    });
}

function publish(routes: Map<string, FakeRoute>, version: string, builds: GameBuild[]) {
    const release = makeRelease({
        version,
        builds,
        minSdk: '0.29.0',
    });
    const tag = `${BASE}/download/v${version}`;
    serve(routes, tag, release);
    routes.set(
        LATEST,
        JSON.stringify({
            ...release.published,
            bundle: { ...release.published.bundle, url: `${tag}/${release.published.bundle?.url}` },
        }),
    );
    return release;
}

/* installed at 1.0.0 with `from`, then 1.1.0 with `to` found, the player's PC being `onWindows` */
async function foundUpdate(from: GameBuild[], to: GameBuild[], onWindows: boolean) {
    windows = onWindows;
    const routes = new Map<string, FakeRoute>();
    publish(routes, '1.0.0', from);
    const installer = installerOver(routes);
    await installer.install(LATEST, (await installer.preview(LATEST)).sha256);
    publish(routes, '1.1.0', to);
    return { installer, routes };
}

const dir = () => path.join(root, 'plugins/demo');
const versionOn = () => {
    const read = readPluginManifest(dir());
    return 'manifest' in read ? read.manifest.version : 'unreadable';
};

describe('SETTINGS-650: an update that only adds a Windows program installs itself on a PC that is not Windows', () => {
    it('SETTINGS-650: on Linux it installs by itself', async () => {
        const { installer } = await foundUpdate([LINUX], [LINUX, EXE], false);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    it('SETTINGS-650: on Linux an added Linux program still holds it', async () => {
        const { installer } = await foundUpdate([LINUX], [LINUX, EXE, OTHER_LINUX], false);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
    });

    it('SETTINGS-905: a new game read inside an emulator is no permission: the update installs by itself', async () => {
        const { installer } = await foundUpdate([LINUX], [LINUX, EXE, IMAGE], false);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    it('SETTINGS-654: on Windows the same update waits for the player', async () => {
        const { installer } = await foundUpdate([LINUX], [LINUX, EXE], true);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        const update = installer.info('demo', dir())?.update;
        expect(update).toMatchObject({ automatic: false });
        expect(update?.wants.map(w => w.label)).toEqual([
            expect.stringMatching(/game\.exe .*when you start it, and Mabel asks$/),
        ]);
    });
});

describe('the Plugins list and Settings for an update held by something else', () => {
    /* held (auto-update off), so what the page is told shows */
    async function held(to: GameBuild[], onWindows: boolean): Promise<PluginView> {
        const { installer } = await foundUpdate([LINUX], to, onWindows);
        await installer.setAutoUpdate('demo', false);
        await installer.checkForUpdates();
        const installed = installer.info('demo', dir());
        const view: PluginView = {
            id: 'demo',
            name: 'Demo demo',
            version: '1.0.0',
            installed,
        } as unknown as PluginView;
        return view;
    }

    it('SETTINGS-651: on Linux the Plugins list does not say the update wants a new permission', async () => {
        const view = await held([LINUX, EXE], false);
        expect(view.installed?.update?.wants).toEqual([]);
        expect(stateOf(view).word).not.toBe('Update wants a new permission');
    });

    it('SETTINGS-652: on Linux Settings has no Review item for it', async () => {
        const items = needsOf([await held([LINUX, EXE], false)]);
        expect(items.map(i => i.key.split(':')[0])).toEqual(['install']);
    });

    it('SETTINGS-654: on Windows the list says it wants a new permission and Settings has a Review item', async () => {
        const view = await held([LINUX, EXE], true);
        expect(stateOf(view).word).toBe('Update wants a new permission');
        expect(needsOf([view]).map(i => i.key.split(':')[0])).toContain('review');
    });

    it('SETTINGS-654: on Linux, with a Linux build added too, it lists that build and not the .exe', async () => {
        const view = await held([LINUX, EXE, OTHER_LINUX], false);
        expect(view.installed?.update?.wants.map(w => w.key)).toEqual([
            expect.stringContaining('#game2'),
        ]);
        expect(stateOf(view).word).toBe('Update wants a new permission');
    });
});

describe('an index pin', () => {
    const pinOf = (builds: GameBuild[]): KnownEntry => {
        const manifest: PluginManifest = makeRelease({ version: '1.1.0', builds }).manifest;
        return {
            id: 'demo',
            repo: 'o/mabel-demo',
            version: '1.1.0',
            url: `${BASE}/download/v1.1.0/demo-1.1.0.zip`,
            sha256: 'a'.repeat(64),
            manifest,
        };
    };
    const held = () => ({
        version: '1.0.0',
        permissions: installedPermissionsOf([LINUX]),
    });
    const installedPermissionsOf = (builds: GameBuild[]) =>
        permissionsOf(makeRelease({ builds }).manifest);

    it('SETTINGS-653: on Linux an index pin that only adds a Windows program adds nothing', () => {
        expect(pinAhead(pinOf([LINUX, EXE]), held(), () => [])?.wants).toEqual([]);
    });

    it('SETTINGS-654: on Windows the same pin still adds it', () => {
        windows = true;
        expect(pinAhead(pinOf([LINUX, EXE]), held(), () => [])?.wants).toHaveLength(1);
    });
});

/* An Allow holds build ids and a permission key holds the pin, so only a plain Windows program
 * (kind written, `*.exe`, no gameCodeSha1) may be left out: its id is the program itself. */
describe('SETTINGS-650: what an update may not slip past a Linux player', () => {
    const SHA_A = 'a'.repeat(40);
    const SHA_B = 'c'.repeat(40);
    const pinned = (sha: string): GameBuild => ({
        id: 'exe',
        name: 'Game.exe',
        kind: 'program',
        gameCodeSha1: [sha],
    });

    async function holds(from: GameBuild[], to: GameBuild[]) {
        const { installer } = await foundUpdate(from, to, false);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        return installer.info('demo', dir())?.update;
    }

    it('SETTINGS-650: a Game.exe keeping its id and changing its game code is asked', async () => {
        const update = await holds([LINUX, pinned(SHA_A)], [LINUX, pinned(SHA_B)]);
        expect(update?.wants).toHaveLength(1);
    });

    it('SETTINGS-650: a Linux build renamed *.exe with another pin is asked', async () => {
        const was: GameBuild = { id: 'exe', name: 'Game.x86_64', kind: 'program' };
        const update = await holds([LINUX, was], [LINUX, pinned(SHA_B)]);
        expect(update?.wants).toHaveLength(1);
    });

    it('SETTINGS-832: an image that becomes a build with no kind, named as the image key reads, is no update (#1067)', async () => {
        const image: GameBuild = { id: 'img', name: 'SH', kind: 'image', sha1: SHA_A };
        const { installer } = await foundUpdate(
            [LINUX, image],
            [LINUX, { id: 'img', name: `SH@image:${SHA_A}` }],
            false,
        );
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.0.0');
        expect(installer.info('demo', dir())?.update?.wants ?? []).toEqual([]);
    });

    it('SETTINGS-650: the same over two updates, one dropping the id and the next bringing it back', async () => {
        const { installer, routes } = await foundUpdate([LINUX, pinned(SHA_A)], [LINUX], false);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
        publish(routes, '1.2.0', [LINUX, pinned(SHA_B)]);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
        expect(installer.info('demo', dir())?.update?.wants).toHaveLength(1);
    });

    it('SETTINGS-905: a new game in an emulator, named *.exe, is not listed at the update', async () => {
        const image: GameBuild = { id: 'emu', name: 'zelda.exe', kind: 'image', sha1: SHA_A };
        const { installer } = await foundUpdate([LINUX], [LINUX, image], false);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
        /* nothing allowed it: the installed copy still lists it as something to read, so the
         * question before it is first read is still open */
        const read = readPluginManifest(dir());
        expect('manifest' in read).toBe(true);
        if ('manifest' in read) {
            const keys = pluginPermissions(read.manifest, PERMISSION_CONTEXT).map(p => p.key);
            expect(keys).toEqual(
                expect.arrayContaining([expect.stringContaining('emu#zelda.exe')]),
            );
        }
    });

    it('SETTINGS-905: the same emulator game beside another Linux build still waits, and lists the Linux build alone', async () => {
        const image: GameBuild = { id: 'emu', name: 'zelda.exe', kind: 'image', sha1: SHA_A };
        const update = await holds([LINUX], [LINUX, image, OTHER_LINUX]);
        expect(update?.wants.map(w => w.key)).toEqual([expect.stringContaining('#game2')]);
    });

    it('SETTINGS-650: a plain program is left out whatever the case of its extension', async () => {
        const upper: GameBuild = { id: 'up', name: 'GAME.EXE', kind: 'program' };
        const { installer } = await foundUpdate([LINUX], [LINUX, upper], false);
        await installer.checkForUpdates();
        expect(versionOn()).toBe('1.1.0');
    });

    describe('SETTINGS-650: with a Windows program to leave out, a download, a file and a second game still ask', () => {
        /* what the pin of `next` asks beyond what `old` was accepted with, as the installer lists it */
        const askedFor = (old: PluginManifest, next: PluginManifest): PluginPermission[] => {
            const had = permissionsOf(old);
            const pin: KnownEntry = {
                id: 'demo',
                repo: 'o/mabel-demo',
                version: '1.1.0',
                url: `${BASE}/download/v1.1.0/demo-1.1.0.zip`,
                sha256: 'a'.repeat(40).padEnd(64, 'a'),
                manifest: next,
            };
            const wants = pinAhead(pin, { version: '1.0.0', permissions: had }, m =>
                addedPermissions(had, fileGrantPermissions(pluginFileGrants(m))),
            )?.wants;
            return wants ?? [];
        };
        const base = () => makeRelease({ builds: [LINUX] }).manifest;
        const next = (o: Parameters<typeof makeRelease>[0] = {}) =>
            makeRelease({ version: '1.1.0', builds: [LINUX, EXE], ...o }).manifest;

        it('a download', () => {
            const added = next({ folders: ['~/Games/Demo'] });
            const withDownload: PluginManifest = {
                ...added,
                games: added.games.map(g => ({
                    ...g,
                    downloads: [
                        { id: 'src', url: 'https://example.com/src.tar', sha256: 'e'.repeat(64) },
                    ],
                })),
            };
            const old = makeRelease({ builds: [LINUX], folders: ['~/Games/Demo'] }).manifest;
            expect(askedFor(old, withDownload)).toHaveLength(1);
        });

        it('a file', () => {
            const old = makeRelease({ builds: [LINUX], folders: ['~/Games/Demo'] }).manifest;
            expect(
                askedFor(old, next({ folders: ['~/Games/Demo'], files: ['a.bin'] })),
            ).toHaveLength(1);
        });

        it('a second game with a Linux build', () => {
            const wants = askedFor(base(), next({ games: ['demo-game', 'g2'], builds: [LINUX] }));
            expect(wants).toHaveLength(1);
            expect(wants[0]?.label).toContain('g2');
        });
    });
});
