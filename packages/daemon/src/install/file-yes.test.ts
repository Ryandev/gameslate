import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { fileLineKeys, pluginFileGrants, type InstalledInfo } from '@mabelguide/sdk';
import type { Os, PcGameAccess } from '@mabelguide/sources';
import { FileGrants } from '../plugins/file-grants.js';
import {
    firstStartRig,
    pinFor,
    savedState,
    wantedFile,
    writeChoice,
} from '../testing/first-start-rig.js';
import { installLatest, root, setup, versionOn } from '../testing/install-harness.js';
import { makeRelease, type ReleaseOptions } from '../testing/plugin-release.js';
import { routeServer } from '../testing/route-server.js';
import { FirstStartInstall } from './first-start.js';
import { heldWithMabel } from './held-with-mabel.js';
import { InstallRoutes } from './install-routes.js';
import { STATE_FILE, readInstallState } from './install-state.js';
import { PluginInstaller } from './installer.js';

/*
 * What "Allow and update" and "Update to <version>" allow (FILES-48): the file lines their card
 * listed and no other, each pressed through the route with the keys the page sends.
 */

const GAMES = '~/Games/Demo';
const MORE = '~/Games/More';
const MORE_LINE = 'Read every file in ~/Games/More to build maps';
const dir = () => path.join(root, 'plugins/demo');
const grantsOf = () => new FileGrants(path.join(root, 'config'), () => {});
const manifestOf = (folders: string[]) => makeRelease({ folders }).manifest;
/* the grants of `folders` not allowed, by their folder */
const notAllowed = (folders: string[]) =>
    grantsOf()
        .getUnaccepted(manifestOf(folders))
        .map(g => g.folder);

/* the lines allowed for the installed version: only those given, none when empty */
function allowOnly(folders: string[]) {
    const grants = grantsOf();
    grants.forget('demo');
    if (folders.length === 0) return;
    const manifest = manifestOf(folders);
    grants.accept(manifest, pluginFileGrants(manifest));
}

const servers: http.Server[] = [];
afterEach(() => {
    for (const server of servers.splice(0)) server.close();
});

/* the page's presses: a POST to the route, as the cog sends it */
async function routesOf(installer: PluginInstaller) {
    const server = routeServer(new InstallRoutes(installer).routes());
    servers.push(server);
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    return async (route: string, body: unknown) => {
        const resp = await fetch(`http://127.0.0.1:${port}/api/plugins/${route}`, {
            method: 'POST',
            body: JSON.stringify(body),
        });
        return { status: resp.status, body: (await resp.json()) as { error?: string } };
    };
}

/* the press of "Allow and update" on the update line, with the keys its card lists */
const pressUpdate = (
    post: Awaited<ReturnType<typeof routesOf>>,
    update: InstalledInfo['update'] | undefined,
) =>
    post('update', {
        pluginId: 'demo',
        sha256: update?.sha256,
        fileKeys: fileLineKeys(update?.wants ?? []),
    });

/* the press of "Update to <version>" on the pin card */
const pressPin = (
    post: Awaited<ReturnType<typeof routesOf>>,
    pin: InstalledInfo['index'] | undefined,
) =>
    post('install-known', {
        pluginId: 'demo',
        sha256: pin?.sha256,
        fileKeys: fileLineKeys(pin?.wants ?? []),
    });

/* a plugin found at its link whose update waits for the player */
async function waitingUpdate(folders: string[]) {
    const s = setup();
    const installer = await installLatest(s, { folders: [GAMES] });
    await installer.setAutoUpdate('demo', false);
    allowOnly([]);
    s.latest({ version: '1.1.0', folders });
    await installer.checkForUpdates();
    return { s, installer, post: await routesOf(installer) };
}

describe('FILES-48: what "Allow and update" allows, at the plugin\'s link', () => {
    it('FILES-48: an update adding no line allows nothing by one press', async () => {
        const { installer, post } = await waitingUpdate([GAMES]);
        const update = installer.info('demo', dir())?.update;
        expect(update?.wants).toEqual([]);
        expect((await pressUpdate(post, update)).status).toBe(200);
        expect(versionOn()).toBe('1.1.0');
        expect(notAllowed([GAMES])).toEqual([GAMES]);
    });

    it('FILES-48: an update adding a line allows that line alone, not one the installed version had', async () => {
        const { installer, post } = await waitingUpdate([GAMES, MORE]);
        const update = installer.info('demo', dir())?.update;
        expect(update?.wants.map(w => w.label)).toEqual([MORE_LINE]);
        expect((await pressUpdate(post, update)).status).toBe(200);
        expect(versionOn()).toBe('1.1.0');
        expect(notAllowed([GAMES, MORE])).toEqual([GAMES]);
    });

    it('FILES-48: a page that did not list a line now asked is refused, and nothing is recorded', async () => {
        const { installer, post } = await waitingUpdate([GAMES, MORE]);
        const update = installer.info('demo', dir())?.update;
        const sent = { pluginId: 'demo', sha256: update?.sha256, fileKeys: [] };
        const refused = await post('update', sent);
        expect(refused.status).toBe(409);
        expect(refused.body.error).toMatch(/changed since you looked/);
        expect(versionOn()).toBe('1.0.0');
        expect(notAllowed([GAMES, MORE])).toEqual([GAMES, MORE]);
        const record = fs.readFileSync(path.join(root, 'config', 'plugin-files.json'), 'utf8');
        expect(JSON.parse(record)).toEqual({ accepted: {} });
    });

    it('FILES-48: a page drawn while a line was allowed elsewhere is refused once that yes is forgotten', async () => {
        const { s, installer, post } = await waitingUpdate([GAMES, MORE]);
        const more = manifestOf([GAMES, MORE]);
        grantsOf().accept(more, pluginFileGrants(more));
        const drawn = installer.info('demo', dir())?.update;
        expect(drawn?.wants).toEqual([]);
        /* another device's Review, or a Remove, forgets the yes before this page presses */
        grantsOf().forget('demo');
        expect(s.installed()).toHaveLength(1);
        const refused = await pressUpdate(post, drawn);
        expect(refused.status).toBe(409);
        expect(versionOn()).toBe('1.0.0');
        expect(notAllowed([GAMES, MORE])).toEqual([GAMES, MORE]);
    });

    it('FILES-48: a request with no keys counts as having listed none', async () => {
        const { installer, post } = await waitingUpdate([GAMES, MORE]);
        const sha256 = installer.info('demo', dir())?.update?.sha256;
        const refused = await post('update', { pluginId: 'demo', sha256 });
        expect(refused.status).toBe(409);
        expect(versionOn()).toBe('1.0.0');
        expect(notAllowed([GAMES, MORE])).toEqual([GAMES, MORE]);
    });

    it('FILES-48: an update asking for nothing takes a request with no keys, and allows nothing', async () => {
        const { installer, post } = await waitingUpdate([GAMES]);
        const sha256 = installer.info('demo', dir())?.update?.sha256;
        expect((await post('update', { pluginId: 'demo', sha256 })).status).toBe(200);
        expect(versionOn()).toBe('1.1.0');
        expect(notAllowed([GAMES])).toEqual([GAMES]);
    });

    it('FILES-48: a key naming no line of the update is refused', async () => {
        const { installer, post } = await waitingUpdate([GAMES, MORE]);
        const update = installer.info('demo', dir())?.update;
        const fileKeys = [...fileLineKeys(update?.wants ?? []), 'files:["~/Other","*"]'];
        const refused = await post('update', {
            pluginId: 'demo',
            sha256: update?.sha256,
            fileKeys,
        });
        expect(refused.status).toBe(409);
        expect(versionOn()).toBe('1.0.0');
        expect(notAllowed([GAMES, MORE])).toEqual([GAMES, MORE]);
    });

    it('FILES-48: an update found before its lines were listed is listed again, then one press allows them', async () => {
        const { s, installer } = await waitingUpdate([GAMES, MORE]);
        /* what an older core saved: the update waiting with no file line listed */
        const saved = readInstallState(root);
        const demo = saved.plugins.demo;
        if (!demo?.pending) throw new Error('no update waiting');
        const older = { ...demo, pending: { ...demo.pending, wants: [] } };
        fs.writeFileSync(
            path.join(root, STATE_FILE),
            JSON.stringify({ ...saved, plugins: { demo: older } }),
        );
        const again = s.make();
        expect(installer).not.toBe(again);
        const update = again.info('demo', dir())?.update;
        expect(update?.wants).toEqual([]);
        const refused = await (
            await routesOf(again)
        )('update', {
            pluginId: 'demo',
            sha256: update?.sha256,
            fileKeys: [],
        });
        expect(refused.status).toBe(409);
        const listed = again.info('demo', dir())?.update;
        expect(listed?.wants.map(w => w.label)).toEqual([MORE_LINE]);
        expect(notAllowed([GAMES, MORE])).toEqual([GAMES, MORE]);
        const pressed = await pressUpdate(await routesOf(again), listed);
        expect(pressed.status).toBe(200);
        expect(notAllowed([GAMES, MORE])).toEqual([GAMES]);
    });
});

/* this Mabel's pin is kept on a Windows PC (PLUGINS-102); the plugin was chosen in Setup */
const WINDOWS: Pick<Os, 'games'> = { games: {} as PcGameAccess };

async function chosenInSetup(folders: string[]) {
    const pin = pinFor('demo', { folders });
    const rig = firstStartRig([pin]);
    writeChoice(['demo']);
    await new FirstStartInstall(rig.make(), wantedFile()).start();
    expect(versionOn()).toBe('1.0.0');
    return (o: ReleaseOptions) => {
        const next = pinFor('demo', { version: '1.2.0', ...o });
        rig.s.routes.set(next.entry.url, next.release.zip);
        return new PluginInstaller({
            ...rig.s.options(),
            known: [next.entry],
            heldWithMabel: heldWithMabel(WINDOWS, [{ pluginId: 'demo' }]),
        });
    };
}

describe('FILES-48: what "Update to <version>" allows', () => {
    it('FILES-48: a pin adding no line allows nothing by one press', async () => {
        const reopen = await chosenInSetup([GAMES]);
        const installer = reopen({ folders: [GAMES] });
        const pin = installer.info('demo', dir())?.index;
        expect(pin?.wants).toEqual([]);
        expect((await pressPin(await routesOf(installer), pin)).status).toBe(200);
        expect(versionOn()).toBe('1.2.0');
        expect(notAllowed([GAMES])).toEqual([GAMES]);
    });

    it('FILES-48: a pin adding a line allows that line alone', async () => {
        const reopen = await chosenInSetup([GAMES]);
        const installer = reopen({ folders: [GAMES, MORE] });
        const pin = installer.info('demo', dir())?.index;
        expect(pin?.wants.map(w => w.label)).toEqual([MORE_LINE]);
        expect((await pressPin(await routesOf(installer), pin)).status).toBe(200);
        expect(versionOn()).toBe('1.2.0');
        expect(notAllowed([GAMES, MORE])).toEqual([GAMES]);
    });

    it('FILES-48: a pin page that did not list the line now asked, or sent no keys, is refused', async () => {
        const reopen = await chosenInSetup([GAMES]);
        const installer = reopen({ folders: [GAMES, MORE] });
        const sha256 = installer.info('demo', dir())?.index?.sha256;
        const post = await routesOf(installer);
        for (const body of [
            { pluginId: 'demo', sha256, fileKeys: [] },
            { pluginId: 'demo', sha256 },
        ]) {
            const refused = await post('install-known', body);
            expect(refused.status).toBe(409);
            expect(refused.body.error).toMatch(/changed since you looked/);
        }
        expect(versionOn()).toBe('1.0.0');
        expect(notAllowed([GAMES, MORE])).toEqual([GAMES, MORE]);
    });

    it('FILES-48: on Windows the pin card and the update line beside it each allow only their own list', async () => {
        const reopen = await chosenInSetup([GAMES]);
        const installer = reopen({ folders: [GAMES, MORE] });
        await installer.applyWaitingUpdates();
        const card = installer.info('demo', dir());
        expect(card?.update?.wants.map(w => w.label)).toEqual([MORE_LINE]);
        expect(card?.index?.wants.map(w => w.label)).toEqual([MORE_LINE]);
        const post = await routesOf(installer);
        expect((await pressPin(post, card?.index)).status).toBe(200);
        expect(versionOn()).toBe('1.2.0');
        expect(notAllowed([GAMES, MORE])).toEqual([GAMES]);
    });

    it('FILES-48: a held pin whose asked lines changed has its list rewritten', async () => {
        const reopen = await chosenInSetup([GAMES]);
        const installer = reopen({ folders: [GAMES, MORE] });
        await installer.applyWaitingUpdates();
        expect(savedState().plugins.demo?.pending?.wants.map(w => w.label)).toEqual([MORE_LINE]);
        /* the player allowed the line elsewhere: the same pin now asks for nothing more */
        const more = manifestOf([GAMES, MORE]);
        grantsOf().accept(more, pluginFileGrants(more));
        await reopen({ folders: [GAMES, MORE] }).applyWaitingUpdates();
        expect(versionOn()).toBe('1.2.0');
    });

    it('FILES-48: a held pin saved with an out of date list is saved again with the list now asked', async () => {
        const reopen = await chosenInSetup([GAMES]);
        await reopen({ folders: [GAMES, MORE] }).applyWaitingUpdates();
        const saved = readInstallState(root);
        const demo = saved.plugins.demo;
        if (!demo?.pending) throw new Error('no update waiting');
        const older = { ...demo, pending: { ...demo.pending, wants: [] } };
        fs.writeFileSync(
            path.join(root, STATE_FILE),
            JSON.stringify({ ...saved, plugins: { demo: older } }),
        );
        expect(savedState().plugins.demo?.pending?.wants).toEqual([]);
        await reopen({ folders: [GAMES, MORE] }).applyWaitingUpdates();
        expect(savedState().plugins.demo?.pending?.wants.map(w => w.label)).toEqual([MORE_LINE]);
    });
});

describe('FILES-48: a kept copy', () => {
    it('FILES-48: the newer pin over a copy with no install record allows its listed line alone', async () => {
        const old = pinFor('demo', { version: '0.9.0', folders: [GAMES] });
        const first = setup({ known: [old.entry] });
        first.routes.set(old.entry.url, old.release.zip);
        await first.make().installKnown('demo', old.entry.sha256);
        fs.rmSync(path.join(root, STATE_FILE));
        allowOnly([]);
        const pin = pinFor('demo', { version: '1.0.0', folders: [GAMES, MORE] });
        const s = setup({ known: [pin.entry] });
        s.routes.set(pin.entry.url, pin.release.zip);
        const installer = s.make();
        const card = installer.info('demo', dir())?.index;
        expect(card?.wants.map(w => w.label)).toEqual([MORE_LINE]);
        const post = await routesOf(installer);
        expect(
            (await post('install-known', { pluginId: 'demo', sha256: card?.sha256 })).status,
        ).toBe(409);
        expect((await pressPin(post, card)).status).toBe(200);
        expect(versionOn()).toBe('1.0.0');
        expect(notAllowed([GAMES, MORE])).toEqual([GAMES]);
    });
});

describe('FILES-48: the yes routes take as many keys as a plugin has lines', () => {
    it('FILES-48: a body of 100 long keys is answered by the daemon, not refused as too large', async () => {
        const { installer, post } = await waitingUpdate([GAMES, MORE]);
        const sha256 = installer.info('demo', dir())?.update?.sha256;
        const fileKeys = Array.from(
            { length: 100 },
            (_, n) => `files:["~/${'a'.repeat(150)}${n}","*"]`,
        );
        expect((await post('update', { pluginId: 'demo', sha256, fileKeys })).status).toBe(409);
    });
});
