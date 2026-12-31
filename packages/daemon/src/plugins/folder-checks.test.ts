import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pluginPermissions, type ReadPlace } from '@mabelguide/sdk';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { recordRun } from '../assets/build-record.js';
import { placesOfGame } from '../game-folders/agreed-folders.js';
import { lookAtFolders, seenOnce } from '../game-folders/folder-checks.js';
import { liveDisk } from '../game-folders/folder-disk.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { ASSET_CODE, grantsFor, loaded } from '../testing/plugin-control.js';
import { PluginControl } from './control.js';
import { lookForListing, type LookAsk, type LookFound } from './listing-look.js';
import { ListingLooks, type ListingDisk } from './listing-looks.js';
import { answerPermissions, gameIsBlocked, permissionListing } from './permission-host.js';
import { answerListing } from './plugins-listing.js';
import { mapsDeleteDepsOf } from '../http/maps-delete-routes.js';
import { deleteMaps } from './delete-maps.js';
import { routeServer } from '../testing/route-server.js';

/* A busy PC is not asked to look at every game's folders for every request of the list
 * (docs/specs/settings.md, SETTINGS-642 to 644, 851 to 853): one look at the disk serves the
 * requests of a short while, no request holds the daemon while it is made, and what a player
 * answered is never part of what is kept. */

let home = '';
let configDir = '';
let games = '';
let now = 0;
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-folder-checks-')));
    vi.stubEnv('HOME', home);
    configDir = path.join(home, '.config');
    fs.mkdirSync(configDir, { recursive: true });
    games = path.join(home, 'Games', 'g');
    fs.mkdirSync(games, { recursive: true });
    fs.writeFileSync(path.join(games, 'g.bin'), 'x');
    now = 0;
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(home, { recursive: true, force: true });
});

/* the folders a list of places says are on the PC */
const foundIn = (places: readonly ReadPlace[]) =>
    places.filter(p => p.here === true).map(p => p.folder);

/* every look at the disk the folder rule makes: the host's and the checks' own */
function diskLooks(under?: string) {
    const spies = (['readdirSync', 'statSync', 'lstatSync', 'readlinkSync'] as const).map(name =>
        vi.spyOn(fs, name),
    );
    const mine = (call: unknown[]) => under === undefined || String(call[0]).includes(under);
    return () => spies.reduce((sum, spy) => sum + spy.mock.calls.filter(mine).length, 0);
}

/* `'daemon'`: the daemon's own clock */
function rig(
    clock: (() => number) | 'daemon' = () => now,
    over: Partial<ConstructorParameters<typeof PluginControl>[0]> = {},
) {
    const world = loaded();
    const game = world.plugins[0]?.manifest.games[0];
    if (game) game.inputs = [{ label: 'Copy', folders: ['~/Games/g'], files: ['*.bin'] }];
    const running = new RunningFolders(
        configDir,
        () => {},
        () => ({ exePath: () => '/nowhere/none', environment: () => '' }),
    );
    const control = new PluginControl({
        buildsWithoutDesk: true,
        loaded: world,
        fileGrants: grantsFor(configDir, world),
        startAssetJob: () => {
            throw new Error('no job in this test');
        },
        downloads: { fileFor: () => Promise.reject(new Error('no downloads')) },
        blocks: new ReadingBlocks(configDir, () => {}),
        reading: () => ({ records: [], activeGame: null }),
        coreVersion: '2.0.0',
        entryFile: '/not-run-by-these-tests',
        localAssetsDir: path.join(home, 'local-assets'),
        currentLocation: () => null,
        onLiveSources: () => {},
        onAssetsUpdated: () => {},
        log: () => {},
        gameFolders: () => gameFolderRoots(home, () => {}, undefined, running),
        refreshFolders: () => Promise.resolve(),
        ...(clock === 'daemon' ? {} : { listingClock: clock }),
        ...over,
    });
    return { control, running, world };
}

const ask = (control: PluginControl) => answerListing(control, () => true);
const gameOf = async (control: PluginControl) => {
    const game = (await ask(control)).plugins[0]?.games[0];
    if (!game) throw new Error('no game listed');
    return game;
};

describe('SETTINGS-642: the folder checks are not redone for every request', () => {
    it('SETTINGS-642: 50 requests of the list look at the disk no more than one, asked one after another or at once', async () => {
        const { control } = rig();
        const looks = diskLooks();
        await ask(control);
        const one = looks();
        expect(one).toBeGreaterThan(0);
        for (let i = 0; i < 24; i += 1) await ask(control);
        await Promise.all(Array.from({ length: 25 }, () => ask(control)));
        expect(looks()).toBe(one);
    });

    it('SETTINGS-642: the answer is the same whether it was looked up or kept', async () => {
        const { control } = rig();
        const first = JSON.stringify(await ask(control));
        expect(JSON.stringify(await ask(control))).toBe(first);
    });

    it('SETTINGS-642: after the lifetime they are looked at again', async () => {
        const { control } = rig();
        /* the control asks for the system's rules once, with its first list */
        await ask(control);
        now += 2000;
        const looks = diskLooks();
        await ask(control);
        const one = looks();
        expect(one).toBeGreaterThan(0);
        now += 1999;
        await ask(control);
        expect(looks()).toBe(one);
        now += 2;
        await ask(control);
        expect(looks()).toBe(one * 2);
    });

    it('SETTINGS-642: with the daemon’s own clock, and nothing passed in, requests close together share one look', async () => {
        const clock = vi.spyOn(performance, 'now').mockReturnValue(10_000);
        const { control } = rig('daemon');
        /* the control asks for the system's rules once, with its first list */
        await ask(control);
        clock.mockReturnValue(50_000);
        const looks = diskLooks();
        await ask(control);
        const one = looks();
        await ask(control);
        expect(looks()).toBe(one);
        clock.mockReturnValue(90_000);
        await ask(control);
        expect(looks()).toBe(one * 2);
    });
});

/* the player's yes to a folder, for the one pattern the game declares (GAMEDIR-45) */
const agreeTo = (dir: string) =>
    fs.writeFileSync(
        path.join(configDir, 'game-folders.json'),
        JSON.stringify({
            agreed: { 'demo/g': [dir] },
            declined: {},
            files: { 'demo/g': { [dir]: ['*.bin'] } },
        }),
    );

describe('SETTINGS-643: a change shows in the very next request', () => {
    it('SETTINGS-643: a folder the player agreed to is listed at once', async () => {
        const { control } = rig();
        expect((await gameOf(control)).sources.map(s => s.folder)).toEqual(['~/Games/g']);
        const elsewhere = path.join(home, 'Apps', 'copy');
        fs.mkdirSync(elsewhere, { recursive: true });
        fs.writeFileSync(path.join(elsewhere, 'g.bin'), 'x');
        agreeTo(elsewhere);
        expect((await gameOf(control)).sources.map(s => s.folder)).toHaveLength(2);
    });

    it('SETTINGS-643: a folder the player forgot is gone at once', async () => {
        const elsewhere = path.join(home, 'Apps', 'copy');
        fs.mkdirSync(elsewhere, { recursive: true });
        fs.writeFileSync(path.join(elsewhere, 'g.bin'), 'x');
        agreeTo(elsewhere);
        const { control, running } = rig();
        expect((await gameOf(control)).sources).toHaveLength(2);
        running.forgetGame('g');
        expect((await gameOf(control)).sources.map(s => s.folder)).toEqual(['~/Games/g']);
    });

    it('SETTINGS-643: plugins loaded again are looked at again by the next request, not kept from before', async () => {
        const { control, world } = rig();
        await ask(control);
        control.setLoaded(world);
        const looks = diskLooks();
        await ask(control);
        expect(looks()).toBeGreaterThan(0);
    });
});

describe('SETTINGS-644: blocks are never part of what is kept', () => {
    it('SETTINGS-644: a game blocked or allowed shows in the next request, with no new look at the disk', async () => {
        const { control } = rig();
        expect((await gameOf(control)).blocked).toBe(false);
        expect(control.setGameBlocked('g', true)).toBeNull();
        const looks = diskLooks();
        expect((await gameOf(control)).blocked).toBe(true);
        expect(looks()).toBe(0);
        expect(control.setGameBlocked('g', false)).toBeNull();
        expect((await gameOf(control)).blocked).toBe(false);
    });

    it('SETTINGS-644: a folder blocked is never the one a build would use, whatever was kept before', async () => {
        const { control: held } = rig();
        expect((await gameOf(held)).build?.folder).toBe('~/Games/g');
        expect(held.setFolderBlocked('~/Games/g', true)).toBeNull();
        const looks = diskLooks();
        const blocked = await gameOf(held);
        expect(looks()).toBe(0);
        expect(blocked.sources.map(s => [s.folder, s.blocked])).toEqual([['~/Games/g', true]]);
        expect(blocked.build?.folder).toBeNull();
        expect(held.setFolderBlocked('~/Games/g', false)).toBeNull();
        expect((await gameOf(held)).build?.folder).toBe('~/Games/g');
    });

    it('SETTINGS-644: a folder blocked by another name it has is blocked in the next list, though the look never followed that name', async () => {
        const { control } = rig();
        expect((await gameOf(control)).sources.map(s => s.blocked)).toEqual([false]);
        fs.symlinkSync(games, path.join(home, 'Games', 'other-name'));
        fs.writeFileSync(
            path.join(configDir, 'reading-blocks.json'),
            JSON.stringify({ games: [], folders: ['~/Games/other-name'] }),
        );
        const game = await gameOf(control);
        expect(game.sources.map(s => s.blocked)).toEqual([true]);
        expect(game.build?.folder).toBeNull();
    });

    it('SETTINGS-644: a game blocked while the look is made is blocked in the list that waited for it', async () => {
        const { disk, next } = heldDisk();
        const { control } = rig(undefined, { listingDisk: disk });
        const asked = gameOf(control);
        const look = await next();
        expect(control.setGameBlocked('g', true)).toBeNull();
        look.answer();
        expect((await asked).blocked).toBe(true);
    });

    it('SETTINGS-644: while a game is blocked, no folder of its is built from, kept or not', async () => {
        const { control } = rig();
        await gameOf(control);
        expect(control.setGameBlocked('g', true)).toBeNull();
        const game = await gameOf(control);
        expect(game.blocked).toBe(true);
        expect(control.startJob('g', '~/Games/g')).not.toBeNull();
    });
});

describe("SETTINGS-701: one permissions answer finds the PC's folders once", () => {
    /* two more games beside `g`, each with maps and a folder of its own */
    function threeGames() {
        const { control, world } = rig();
        const plugin = world.plugins[0];
        const [game] = plugin?.manifest.games ?? [];
        const assets = world.assets.get('g');
        if (!plugin || !game || !assets) throw new Error('no game');
        for (const id of ['h', 'i']) {
            plugin.manifest.games.push({
                ...game,
                id,
                inputs: [{ label: 'Copy', folders: [`~/Games/${id}`], files: ['*.bin'] }],
            });
            world.assets.set(id, assets);
            const dir = path.join(home, 'Games', id);
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, `${id}.bin`), 'x');
        }
        return { control, made: vi.spyOn(control.opts, 'gameFolders') };
    }

    it('SETTINGS-701: the list of every game finds them once, and the next list again', () => {
        const { control, made } = threeGames();
        const list = permissionListing(control);
        expect(list.games.map(g => g.gameId)).toEqual(['g', 'h', 'i']);
        expect(made).toHaveBeenCalledTimes(1);
        permissionListing(control);
        expect(made).toHaveBeenCalledTimes(2);
    });

    it('SETTINGS-701, SETTINGS-852: the list of every game asks about each folder, listing and file once, though games share them', () => {
        const { control } = threeGames();
        /* game i also reads game h's folder, so a folder two games name is asked for once */
        const shared = control
            .manifests()
            .flatMap(m => m.manifest.games)
            .find(g => g.id === 'i');
        shared?.inputs.push({ label: 'Other', folders: ['~/Games/h'], files: ['*.bin'] });
        /* what the folder rule asks of the disk, by seam and path */
        const asked = new Map<string, number>();
        const counted =
            <R>(seam: string, ask: (p: string) => R) =>
            (p: string): R => {
                const key = `${seam} ${p}`;
                asked.set(key, (asked.get(key) ?? 0) + 1);
                return ask(p);
            };
        vi.spyOn(control.opts, 'gameFolders').mockImplementation(() => {
            const pc = gameFolderRoots(home, () => {});
            const disk = pc.disk ?? liveDisk;
            return {
                ...pc,
                disk: {
                    entries: counted('entries', d => disk.entries(d)),
                    stat: counted('stat', p => disk.stat(p)),
                },
                host: {
                    ...pc.host,
                    realFolder: counted('realFolder', f => pc.host.realFolder(f)),
                    list: counted('list', f => pc.host.list(f)),
                },
            };
        });
        const list = permissionListing(control);
        expect(list.games.map(g => g.gameId)).toEqual(['g', 'h', 'i']);
        /* the folders of all three games were really looked at */
        for (const id of ['g', 'h', 'i'])
            expect([...asked.keys()].some(k => k.endsWith(path.join('Games', id)))).toBe(true);
        expect([...asked].filter(([, count]) => count > 1)).toEqual([]);
    });

    it('SETTINGS-701: whether one game is blocked finds them once, and sees a block at once', () => {
        const { control, made } = threeGames();
        expect(gameIsBlocked(control, 'h')).toBe(false);
        expect(made).toHaveBeenCalledTimes(1);
        expect(control.setGameBlocked('h', true)).toBeNull();
        expect(gameIsBlocked(control, 'h')).toBe(true);
        expect(gameIsBlocked(control, 'i')).toBe(false);
    });

    it('SETTINGS-701: a folder agreed to between two lists is in the second', () => {
        const { control } = threeGames();
        const listed = () => JSON.stringify(permissionListing(control).games[0]).split('"folder"');
        const before = listed().length;
        const elsewhere = path.join(home, 'Apps', 'copy');
        fs.mkdirSync(elsewhere, { recursive: true });
        fs.writeFileSync(path.join(elsewhere, 'g.bin'), 'x');
        agreeTo(elsewhere);
        expect(listed()).toHaveLength(before + 1);
    });
});

/* a disk that answers a look only when the test lets it */
function heldDisk() {
    const waiting: Array<{ ask: LookAsk; answer: () => void; fail: (e: Error) => void }> = [];
    const pc = () => gameFolderRoots(home, () => {});
    const disk: ListingDisk = {
        live: pc,
        look: asked =>
            new Promise<LookFound>((resolve, reject) =>
                waiting.push({
                    ask: asked,
                    answer: () => resolve(lookForListing(pc(), asked, () => {})),
                    fail: reject,
                }),
            ),
    };
    const next = async () => {
        await vi.waitFor(() => expect(waiting).not.toHaveLength(0));
        const look = waiting.shift();
        if (!look) throw new Error('no look was asked for');
        return look;
    };
    return { disk, next, waiting };
}

const NOTHING: LookAsk = { games: [], plugins: [], blockedFolders: [] };

async function served(control: PluginControl, isPaired = () => true) {
    const server = routeServer(control.routes(isPaired));
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no port');
    const get = (at: string) => fetch(`http://127.0.0.1:${address.port}${at}`);
    return { get, close: () => server.close() };
}

describe('SETTINGS-851: the list waits for the disk, the daemon does not', () => {
    it('SETTINGS-851: while the disk answers nothing, other requests are answered, and the list once it does', async () => {
        const { disk, next, waiting } = heldDisk();
        const { control } = rig(undefined, { listingDisk: disk });
        const { get, close } = await served(control);
        try {
            let listed = false;
            const pages = [get('/api/plugins'), get('/api/plugins')].map(async asked => {
                const res = await asked;
                listed = true;
                return res;
            });
            const look = await next();
            /* the loop is free: a request that comes now is answered, the look still held */
            expect((await get('/api/maps-built/g')).status).toBe(200);
            expect(listed).toBe(false);
            look.answer();
            const [first, second] = await Promise.all(pages);
            const body = JSON.parse((await first?.text()) ?? '');
            expect(body.plugins[0].games[0].sources).toHaveLength(1);
            expect(await second?.text()).toBe(JSON.stringify(body));
            expect(waiting).toHaveLength(0);
        } finally {
            close();
        }
    });

    it("SETTINGS-851: making the answer asks the disk nothing about a game's folders or maps", async () => {
        const { disk, next } = heldDisk();
        const { control } = rig(undefined, { listingDisk: { ...disk, live: () => live } });
        const live = gameFolderRoots(home, () => {});
        const asked = ask(control);
        const look = await next();
        look.answer();
        const looks = diskLooks();
        const reads = vi.spyOn(fs, 'readFileSync');
        await asked;
        /* the look itself was made by `answer`, before the spies */
        expect(looks()).toBe(0);
        const read = reads.mock.calls.map(c => path.basename(String(c[0])));
        expect(read).not.toContain('.last-build.json');
        /* its own few records, each read a few times whatever the number of games */
        expect(read.length).toBeLessThan(12);
    });

    it('SETTINGS-851: a look that fails is said to the page that asked, and the next request looks again', async () => {
        const { disk, next } = heldDisk();
        const log = vi.fn();
        const { control } = rig(undefined, { listingDisk: disk, log });
        const { get, close } = await served(control);
        try {
            const failed = get('/api/plugins');
            (await next()).fail(new Error('the disk went away'));
            const res = await failed;
            expect(res.status).toBe(500);
            expect(await res.text()).not.toContain('went away');
            expect(log.mock.calls.flat().join()).toContain('the disk went away');
            const again = get('/api/plugins');
            (await next()).answer();
            expect((await again).status).toBe(200);
        } finally {
            close();
        }
    });

    it('SETTINGS-851: a device removed while its list is made gets none of it', async () => {
        const { disk, next } = heldDisk();
        const { control } = rig(undefined, { listingDisk: disk });
        let paired = true;
        const { get, close } = await served(control, () => paired);
        try {
            const asked = get('/api/plugins');
            const look = await next();
            paired = false;
            look.answer();
            const res = await asked;
            expect(res.status).toBe(403);
            expect(await res.text()).not.toContain('plugins');
        } finally {
            close();
        }
    });

    it('SETTINGS-851: a page that went away meanwhile is not asked about again', async () => {
        const { disk, next } = heldDisk();
        const { control } = rig(undefined, { listingDisk: disk });
        const isPaired = vi.fn(() => true);
        const route = control.routes(isPaired).find(r => r.path === '/api/plugins');
        const responses: http.ServerResponse[] = [];
        const server = http.createServer((req, res) => {
            responses.push(res);
            route?.handle(req, res, '');
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const address = server.address();
        if (address === null || typeof address === 'string') throw new Error('no port');
        try {
            const page = http.get(`http://127.0.0.1:${address.port}/api/plugins`);
            page.on('error', () => {});
            const look = await next();
            page.destroy();
            await vi.waitFor(() => expect(responses[0]?.destroyed).toBe(true));
            look.answer();
            await control.looks.current(() => NOTHING);
            await new Promise(r => setImmediate(r));
            expect(isPaired).toHaveBeenCalledTimes(1);
        } finally {
            server.close();
        }
    });
});

describe("SETTINGS-890: the Permissions page's list is made from the look, off the event loop", () => {
    it('SETTINGS-890: while the disk answers nothing, other requests are answered, and the list once it does', async () => {
        const { disk, next, waiting } = heldDisk();
        const { control } = rig(undefined, { listingDisk: disk });
        const { get, close } = await served(control);
        try {
            let listed = false;
            const page = get('/api/permissions').then(res => {
                listed = true;
                return res;
            });
            const look = await next();
            expect((await get('/api/maps-built/g')).status).toBe(200);
            expect(listed).toBe(false);
            look.answer();
            const body: { games: Array<{ gameId: string }> } = JSON.parse(
                await (await page).text(),
            );
            expect(body.games.map(g => g.gameId)).toEqual(['g']);
            expect(waiting).toHaveLength(0);
        } finally {
            close();
        }
    });

    it('SETTINGS-890: the list made from the look is the list made on the spot', async () => {
        const { control } = rig();
        const made = await answerPermissions(control);
        expect(JSON.stringify(made)).toBe(JSON.stringify(permissionListing(control)));
        expect(made.games).toHaveLength(1);
    });

    it('SETTINGS-890: a look that fails is said to the page, and the next request looks again', async () => {
        const { disk, next } = heldDisk();
        const log = vi.fn();
        const { control } = rig(undefined, { listingDisk: disk, log });
        const { get, close } = await served(control);
        try {
            const failed = get('/api/permissions');
            (await next()).fail(new Error('the disk went away'));
            const res = await failed;
            expect(res.status).toBe(500);
            expect(await res.text()).not.toContain('went away');
            const again = get('/api/permissions');
            (await next()).answer();
            expect((await again).status).toBe(200);
        } finally {
            close();
        }
    });
});

describe("SETTINGS-701: the Permissions page's list, made from the look, asks the disk each thing once", () => {
    it('SETTINGS-701, SETTINGS-890: the look asks about each folder, listing and file once, and making the list asks nothing', async () => {
        const asked = new Map<string, number>();
        const counted =
            <R>(seam: string, answer: (p: string) => R) =>
            (p: string): R => {
                const key = `${seam} ${p}`;
                asked.set(key, (asked.get(key) ?? 0) + 1);
                return answer(p);
            };
        const counting = () => {
            const pc = gameFolderRoots(home, () => {});
            const disk = pc.disk ?? liveDisk;
            return {
                ...pc,
                disk: {
                    entries: counted('entries', d => disk.entries(d)),
                    stat: counted('stat', p => disk.stat(p)),
                },
                host: {
                    ...pc.host,
                    realFolder: counted('realFolder', f => pc.host.realFolder(f)),
                    list: counted('list', f => pc.host.list(f)),
                },
            };
        };
        /* held, as the daemon holds its own: finding the PC's folders is not part of making the list */
        const live = gameFolderRoots(home, () => {});
        const disk: ListingDisk = {
            live: () => live,
            look: a => Promise.resolve(lookForListing(counting(), a, () => {})),
        };
        const { control, world } = rig(undefined, { listingDisk: disk });
        const plugin = world.plugins[0];
        const [game] = plugin?.manifest.games ?? [];
        const assets = world.assets.get('g');
        if (!plugin || !game || !assets) throw new Error('no game');
        for (const id of ['h', 'i']) {
            /* each also reads game g's folder, so a folder several games name is asked for once */
            plugin.manifest.games.push({
                ...game,
                id,
                inputs: [
                    { label: 'Copy', folders: [`~/Games/${id}`, '~/Games/g'], files: ['*.bin'] },
                ],
            });
            world.assets.set(id, assets);
            fs.mkdirSync(path.join(home, 'Games', id), { recursive: true });
            fs.writeFileSync(path.join(home, 'Games', id, `${id}.bin`), 'x');
        }
        const list = await answerPermissions(control);
        expect(list.games.map(g => g.gameId)).toEqual(['g', 'h', 'i']);
        for (const id of ['g', 'h', 'i'])
            expect([...asked.keys()].some(k => k.endsWith(path.join('Games', id)))).toBe(true);
        expect([...asked].filter(([, count]) => count > 1)).toEqual([]);
        /* and the list itself, made from the look, asks the disk nothing more */
        const before = [...asked.values()].reduce((a, b) => a + b, 0);
        const looks = diskLooks();
        await answerPermissions(control);
        expect(looks()).toBe(0);
        expect([...asked.values()].reduce((a, b) => a + b, 0)).toBe(before);
    });
});

describe('SETTINGS-852: a look is asked for once, and one at a time', () => {
    it('SETTINGS-852: one request looks at each folder and file once, however many games ask', async () => {
        const { control, world } = rig();
        const plugin = world.plugins[0];
        const [game] = plugin?.manifest.games ?? [];
        const assets = world.assets.get('g');
        if (!plugin || !game || !assets) throw new Error('no game');
        for (const id of ['h', 'i']) {
            plugin.manifest.games.push({ ...game, id });
            world.assets.set(id, assets);
        }
        const spies = [vi.spyOn(fs, 'readdirSync'), vi.spyOn(fs, 'statSync')];
        await ask(control);
        for (const spy of spies) {
            const paths = spy.mock.calls.map(c => JSON.stringify(c)).filter(c => c.includes(home));
            const twice = paths.filter((p, i) => paths.indexOf(p) !== i);
            expect(paths).not.toHaveLength(0);
            expect(twice).toEqual([]);
        }
    });

    it('SETTINGS-852: a failure is held for the look as an answer is', () => {
        const pc = gameFolderRoots(home, () => {});
        const list = vi.fn(() => {
            throw new Error('refused');
        });
        const once = seenOnce({ ...pc, host: { ...pc.host, list } });
        expect(() => once.host.list('/a')).toThrow('refused');
        expect(() => once.host.list('/a')).toThrow('refused');
        expect(list).toHaveBeenCalledTimes(1);
    });

    it('SETTINGS-852: requests that come after a change wait for the look under way, then share one', async () => {
        const { disk, next, waiting } = heldDisk();
        const looks = new ListingLooks(disk, () => now);
        const before = looks.current(() => NOTHING);
        const first = await next();
        looks.invalidate();
        const after = [looks.current(() => NOTHING), looks.current(() => NOTHING)];
        await new Promise(r => setImmediate(r));
        expect(waiting).toHaveLength(0);
        first.answer();
        (await next()).answer();
        const [a, b] = await Promise.all(after);
        expect(a).toBe(b);
        /* the first asker isn't given what was found before the change either */
        expect(await before).toBe(a);
        expect(waiting).toHaveLength(0);
    });
});

describe('SETTINGS-655: a slow look is shared by the requests that waited for it', () => {
    it('SETTINGS-655: requests made in the first 2 seconds of a look get it, however long it takes', async () => {
        const { disk, next, waiting } = heldDisk();
        const looks = new ListingLooks(disk, () => now);
        const first = looks.current(() => NOTHING);
        const look = await next();
        now = 1999;
        const second = looks.current(() => NOTHING);
        now = 60_000;
        look.answer();
        expect(await second).toBe(await first);
        expect(waiting).toHaveLength(0);
    });

    it('SETTINGS-655: a game whose maps are not built is asked for its existing folders alone, not looked at in full', () => {
        const { running, world } = rig();
        const game = world.plugins[0]?.manifest.games[0];
        if (!game) throw new Error('no game');
        const pc = gameFolderRoots(home, () => {}, undefined, running);
        const full = diskLooks();
        lookAtFolders(game, pc, { pluginId: 'demo', paired: true });
        const everything = full();
        vi.restoreAllMocks();
        const looks = diskLooks();
        const places = placesOfGame(game, pc, { pluginId: 'demo', paired: true });
        expect(foundIn(places)).toEqual(['~/Games/g']);
        expect(looks()).toBeLessThan(everything);
        const found = lookForListing(
            pc,
            { ...NOTHING, games: [{ pluginId: 'demo', game, offered: false, maps: null }] },
            () => {},
        );
        expect(found.checked).toEqual([]);
    });
});

describe('SETTINGS-679: the list is never more than the lifetime behind the disk', () => {
    it('SETTINGS-679: a request made 2 seconds after a slow look began waits for the next one', async () => {
        const { disk, next } = heldDisk();
        const looks = new ListingLooks(disk, () => now);
        const first = looks.current(() => NOTHING);
        const slow = await next();
        now = 2000;
        const late = looks.current(() => NOTHING);
        slow.answer();
        const old = await first;
        (await next()).answer();
        expect(await late).not.toBe(old);
    });

    it('SETTINGS-679: a folder that appears is listed once the last look is 2 seconds old', async () => {
        const { control, world } = rig();
        const input = world.plugins[0]?.manifest.games[0]?.inputs[0];
        if (!input) throw new Error('no input');
        input.folders.push('~/Games/new');
        expect((await gameOf(control)).sources).toHaveLength(1);
        fs.mkdirSync(path.join(home, 'Games', 'new'));
        fs.writeFileSync(path.join(home, 'Games', 'new', 'n.bin'), 'x');
        now += 2000;
        expect((await gameOf(control)).sources).toHaveLength(2);
    });
});

describe('FILES-41: a folder the player switched off is said to be, on the PC or not', () => {
    /* what the listing says of the game's two folders, one of them never on this PC */
    const said = async (answers: (r: ReturnType<typeof rig>) => void) => {
        const r = rig();
        const game = r.control.manifests()[0]?.manifest.games[0];
        if (game?.inputs[0]) game.inputs[0].folders = ['~/Games/g', '~/Games/later'];
        answers(r);
        const { plugins } = await answerListing(r.control, () => true);
        const [plugin] = plugins;
        const of = (places: readonly ReadPlace[] | undefined) =>
            Object.fromEntries((places ?? []).map(p => [p.folder, [p.here, p.blocked]]));
        expect(of(plugin?.files.places)).toEqual(of(plugin?.games[0]?.places));
        return of(plugin?.games[0]?.places);
    };

    it('FILES-41: nothing is switched off until the player does', async () => {
        expect(await said(() => {})).toEqual({
            '~/Games/g': [true, undefined],
            '~/Games/later': [false, undefined],
        });
    });

    it('FILES-41: a folder that is blocked and gone is still off, by any name it has', async () => {
        const blocked = await said(r => {
            expect(r.control.opts.blocks.setFolder('~/Games/later', true, true)).toBeNull();
        });
        expect(blocked).toEqual({
            '~/Games/g': [true, undefined],
            '~/Games/later': [false, 'folder'],
        });
    });

    it('FILES-41: with the game blocked, every folder of it is off', async () => {
        const off = await said(r => {
            expect(r.control.opts.blocks.setGame('g', true, true)).toBeNull();
        });
        expect(off).toEqual({ '~/Games/g': [true, 'game'], '~/Games/later': [false, 'game'] });
    });

    it('FILES-41: a folder switched off is off by itself, with its game blocked too', async () => {
        const off = await said(r => {
            expect(r.control.opts.blocks.setGame('g', true, true)).toBeNull();
            expect(r.control.opts.blocks.setFolder('~/Games/later', true, true)).toBeNull();
        });
        expect(off).toEqual({ '~/Games/g': [true, 'game'], '~/Games/later': [false, 'folder'] });
    });

    it('FILES-41: while what was blocked can’t be read, no folder is said to be switched off', async () => {
        const off = await said(() =>
            fs.writeFileSync(path.join(configDir, 'reading-blocks.json'), '{'),
        );
        expect(off).toEqual({ '~/Games/g': [true, 'game'], '~/Games/later': [false, 'game'] });
    });
});

describe('FILES-41: maps held keep a later folder off too', () => {
    it('FILES-41: after the plugin’s maps are switched off, a folder that was never here is off', async () => {
        const { control } = rig();
        const game = control.manifests()[0]?.manifest.games[0];
        if (game?.inputs[0]) game.inputs[0].folders = ['~/Games/g', '~/Games/later'];
        control.setFeature('demo', 'assets', false);
        const { places } = await gameOf(control);
        const later = places?.find(p => p.folder === '~/Games/later');
        expect(later).toMatchObject({ here: false, blocked: 'folder' });
    });
});

describe('FILES-39: a hidden plugin’s folders are said to be on the PC, and no more', () => {
    it('FILES-39: an empty folder of a hidden plugin is found, with nothing said of what is in it', async () => {
        const { control, world } = rig();
        fs.rmSync(path.join(games, 'g.bin'));
        const listed = async () => {
            const { plugins, hidden } = await ask(control);
            return (plugins[0] ?? hidden[0])?.files.places?.map(p => [p.here, p.unused]);
        };
        const [plugin] = world.plugins;
        if (!plugin) throw new Error('no plugin');
        fs.symlinkSync(home, path.join(home, 'Games', 'out'));
        const [input] = plugin.manifest.games[0]?.inputs ?? [];
        if (input) input.folders = ['~/Games/g', '~/Games/out'];
        expect(await listed()).toEqual([
            [true, undefined],
            [true, 'other'],
        ]);
        control.setLoaded({ ...world, plugins: [], assets: new Map(), hidden: [plugin] });
        expect(await listed()).toEqual([
            [true, undefined],
            [true, undefined],
        ]);
    });
});

describe('GAMEDIR-54: the variable a game’s folder is looked for in is named', () => {
    it('GAMEDIR-54: on the plugin’s page, and it is no permission an update asks about', async () => {
        const r = rig();
        const { manifest } = r.control.manifests()[0] ?? {};
        const [game] = manifest?.games ?? [];
        if (!manifest || !game) throw new Error('no game');
        const lines = async () =>
            (await answerListing(r.control, () => true)).plugins[0]?.mayRead.join('\n');
        expect(await lines()).not.toContain('SHIP_HOME');
        game.dataFolderEnv = 'SHIP_HOME';
        now += 60_000;
        expect(await lines()).toContain(
            'Read one setting (environment variable) of Game while it runs, SHIP_HOME, to find the folder its files are in',
        );
        expect(JSON.stringify(pluginPermissions(manifest))).not.toContain('SHIP_HOME');
    });
});

describe('SETTINGS-853: what ends or changes shows in the next list', () => {
    const mapsOf = async (control: PluginControl) => (await gameOf(control)).maps.state;
    const build = () =>
        recordRun(
            path.join(home, 'local-assets', 'g'),
            { outcome: 'done', built: 1, replacedAll: true },
            ASSET_CODE,
            new Date(0),
        );

    it('SETTINGS-853: a finished build', async () => {
        let finish = () => {};
        const { control } = rig(undefined, {
            startAssetJob: () => ({
                done: new Promise(resolve => {
                    finish = () => {
                        build();
                        resolve({
                            built: 1,
                            upToDate: 0,
                            failed: 0,
                            cancelled: false,
                            failures: [],
                            undeclaredPinCategories: [],
                        } as never);
                    };
                }),
                cancel: () => {},
            }),
        });
        expect(control.startJob('g', '~/Games/g')).toBeNull();
        expect(await mapsOf(control)).toBe('none');
        await vi.waitFor(() => {
            finish();
            expect(control.currentJob()?.state).toBe('done');
        });
        expect(await mapsOf(control)).toBe('built');
    });

    it('SETTINGS-853: maps deleted, in the list a screen asks for the moment it is told', async () => {
        build();
        const told: Array<Promise<string>> = [];
        const { control } = rig(undefined, {
            onAssetsUpdated: () => {
                told.push(mapsOf(control));
            },
        });
        expect(await mapsOf(control)).toBe('built');
        expect(await deleteMaps(mapsDeleteDepsOf(control), 'g')).toMatchObject({ kind: 'deleted' });
        expect(await Promise.all(told)).toEqual(['none']);
    });

    it('SETTINGS-853: deleted maps', async () => {
        build();
        const { control } = rig();
        expect(await mapsOf(control)).toBe('built');
        const over = control.deleting.claim('g', null);
        if (typeof over === 'string') throw new Error(over);
        fs.rmSync(path.join(home, 'local-assets'), { recursive: true });
        over();
        expect(await mapsOf(control)).toBe('none');
    });
});
