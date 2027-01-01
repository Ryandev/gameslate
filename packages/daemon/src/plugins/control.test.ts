import fs from 'node:fs';
import {
    FileGrants,
    GRANTS_DAMAGED,
    GRANTS_UNREADABLE,
    GRANTS_UNWRITABLE,
    PLUGIN_CHANGED,
    REVIEW_FIRST,
    reviewAgain,
} from './file-grants.js';
import os from 'node:os';
import path from 'node:path';
import {
    declaredFiles,
    PluginManifestSchema,
    MapsBuiltResponseSchema,
    PluginsResponseSchema,
    type DeclaredPinCategories,
} from '@mabelguide/sdk';
import type { PinnedSource } from '../config/build-pins.js';
import { recordRun } from '../assets/build-record.js';
import type { JobResult } from '../assets/job.js';
import { errorFromWorker, LISTING_FAILED, LISTING_FAILED_CODE } from '../assets/job-listing.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    assetJobFor,
    PluginControl,
    registryInputsFor,
    type PluginControlOptions,
} from './control.js';
import {
    gameFolderRoots,
    pluginFolderProblem,
    type PcGameFolders,
} from '../game-folders/game-folders.js';
import { posixHost } from '../game-folders/folder-host.js';
import { cantTellText } from '../game-folders/windows-known-folders.js';
import {
    folderInputs,
    MAX_INPUT_FILE_BYTES,
    MAX_TYPED_INPUT_FILE_BYTES,
    MAX_INPUT_FILES,
    offeredFolders,
    offeredInputs,
    readableInputs,
} from '../game-folders/input-folders.js';
import { SWITCHES_UNUSABLE } from './settings.js';
import { ASSET_CODE, grantsFor, loaded, PIN_CATEGORIES } from '../testing/plugin-control.js';
import { routeServer } from '../testing/route-server.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import type { InstallRoutes } from '../install/install-routes.js';
import type { PluginInstaller } from '../install/installer.js';

let home = '';
const pcFolders = () => gameFolderRoots(home, () => {});
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-home-'));
    vi.stubEnv('HOME', home);
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const SOURCE = { id: 'source', url: 'https://example.com/source.tgz', sha256: 'b'.repeat(64) };

function control(
    opts: {
        onLiveSources?: (s: PinnedSource[]) => void;
        result?: JobResult;
        /* what the job writes to the game's local-assets folder before it finishes */
        writes?: Record<string, string>;
        onAssetsUpdated?: (gameId: string) => void;
        log?: (line: string) => void;
        /* more manifest fields (credits, author) */
        manifest?: Record<string, unknown>;
        /* false: the player hasn't said yes to the plugin's files (FILES-09) */
        filesAccepted?: false;
        /* this PC's folders, and asking again before a build (FILES-19) */
        gameFolders?: () => PcGameFolders;
        refreshFolders?: () => Promise<void>;
        reading?: PluginControlOptions['reading'];
        /* the job ends with this error instead of a result */
        fails?: Error;
        install?: PluginControlOptions['install'];
    } = {},
) {
    const configDir = path.join(home, '.config');
    const result = opts.result ?? {
        built: 1,
        upToDate: 0,
        failed: 0,
        cancelled: false,
        undeclaredPinCategories: [],
    };
    return new PluginControl({
        loaded: loaded([], opts.manifest),
        fileGrants:
            opts.filesAccepted === false
                ? new FileGrants(configDir, opts.log ?? (() => {}))
                : grantsFor(configDir, loaded([], opts.manifest)),
        startAssetJob: (_entry, job) => {
            for (const [name, text] of Object.entries(opts.writes ?? {})) {
                fs.mkdirSync(job.outDir, { recursive: true });
                fs.writeFileSync(path.join(job.outDir, name), text);
            }
            return {
                done: opts.fails ? Promise.reject(opts.fails) : Promise.resolve(result),
                cancel: () => {},
            };
        },
        downloads: noDownloads,
        blocks: new ReadingBlocks(configDir, () => {}),
        reading: opts.reading ?? (() => ({ records: [], activeGame: null })),
        coreVersion: '2.0.0',
        entryFile: '/not-run-by-these-tests',
        localAssetsDir: path.join(home, 'local-assets'),
        onLiveSources: opts.onLiveSources ?? (() => {}),
        onAssetsUpdated: opts.onAssetsUpdated ?? (() => {}),
        log: opts.log ?? (() => {}),
        gameFolders: opts.gameFolders ?? (() => pcFolders()),
        refreshFolders: opts.refreshFolders ?? (() => Promise.resolve()),
        ...(opts.install ? { install: opts.install } : {}),
    });
}

const noDownloads = {
    fileFor: () => Promise.reject(new Error('this test declares no downloads')),
};
/* the blocks part of GET /api/plugins */
const routeBlocks = (c: PluginControl) => c.listing().blocks;
/* lets the job's own steps (fetching its downloads, starting its worker) run */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/* a job from the offered folder, with map building on, once it has finished */
async function finishedJob(c: PluginControl) {
    fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
    c.setFeature('demo', 'assets', true);
    expect(c.startJob('g', '~/Games/g')).toBeNull();
    await settle();
    return c.currentJob();
}

describe('PluginControl', () => {
    it("lists plugins with their switches, offering only the manifest's folders that exist", () => {
        fs.mkdirSync(path.join(home, 'Games/g'), { recursive: true });
        const [view] = control().list();
        expect(view).toMatchObject({
            id: 'demo',
            /* tested with 1.0.0 only, the core is 2.0.0: older, so nothing for the player to do */
            untested: false,
            features: {
                live: { available: true, on: true },
                assets: { available: true, on: true },
            },
            games: [{ id: 'g', sources: [{ label: 'Steam copy', folder: '~/Games/g' }] }],
        });
    });

    it('FIRSTRUN-32: a plugin with no emulated game and no listed Windows program says it reads nothing on Windows', () => {
        expect(control().list()[0]?.readsOnWindows).toBe(false);
    });

    it('SETTINGS-150: the card is marked not tested only when a newer core is listed that the player can update to', () => {
        const markedFor = (testedWith: string[]) =>
            control({ manifest: { testedWith } }).list()[0]?.untested;
        expect(markedFor(['3.0.0'])).toBe(true);
        expect(markedFor(['1.0.0'])).toBe(false);
        expect(markedFor([])).toBe(false);
        expect(markedFor(['2.0.0', '3.0.0'])).toBe(false);
    });

    it('FILES-32: lists the files and folders the manifest looks in for a game that can build maps, even when none exists', () => {
        const [view] = control().list();
        const lines = view?.games[0]?.lookedFor;
        expect(lines?.map(l => l.folder).sort()).toEqual(
            ['~/Games/g', '~/ROMs/g', '~/roms/missing'].sort(),
        );
        expect(lines?.every(l => l.files.length > 0)).toBe(true);
        expect(view?.games[0]?.sources).toEqual([]);
    });

    it('SETTINGS-148: a build that listed nothing to build ends Failed saying so, never Done with 0 built', async () => {
        const nothing = {
            built: 0,
            upToDate: 0,
            failed: 0,
            cancelled: false,
            undeclaredPinCategories: [],
        };
        const job = await finishedJob(control({ result: nothing }));
        expect(job).toMatchObject({
            state: 'failed',
            error: 'Nothing in that folder is a Game file.',
        });
        /* a run that kept everything up to date is not this */
        const kept = await finishedJob(control({ result: { ...nothing, upToDate: 3 } }));
        expect(kept?.state).toBe('done');
    });

    it("SETTINGS-149: a listing that couldn't read the file says it isn't one of the game's, and never the plugin's own words", async () => {
        const job = await finishedJob(
            control({
                fails: errorFromWorker({ message: LISTING_FAILED, code: LISTING_FAILED_CODE }),
            }),
        );
        expect(job).toMatchObject({ state: 'failed', error: "This isn't a Game file." });
        /* the same words with no code are only words: any other failure keeps its own */
        const said = await finishedJob(control({ fails: new Error(LISTING_FAILED) }));
        expect(said).toMatchObject({ state: 'failed', error: LISTING_FAILED });
        /* any other failure keeps its own words */
        const other = await finishedJob(control({ fails: new Error('the disk is full') }));
        expect(other).toMatchObject({ state: 'failed', error: 'the disk is full' });
    });

    it("SETTINGS-53: lists the manifest's author and credits, and none for a manifest without them", () => {
        const credits = [
            {
                name: 'zeldaret/oot',
                for: 'symbol addresses',
                url: 'https://github.com/zeldaret/oot',
            },
            { name: 'A TAS movie', for: 'the routes checked against' },
        ];
        const [view] = control({ manifest: { author: 'Someone', credits } }).list();
        expect(view).toMatchObject({ author: 'Someone', credits });
        expect(PluginsResponseSchema.shape.plugins.element.parse(view).credits).toEqual(credits);
        expect(control().list()[0]).toMatchObject({ author: null, credits: [] });
    });

    /* a ChimeraOS PC with EmuDeck has an ~/Emulation/roms/n64 holding only its placeholder .txt
     * files, ahead of the content folder that holds the ROMs: offering only the first folder that
     * exists left every N64 game with nothing to build from (2026-12-06) */
    it('offers every listed folder that exists, not only the first', () => {
        fs.mkdirSync(path.join(home, 'ROMs/g'), { recursive: true });
        fs.mkdirSync(path.join(home, 'Games/g'), { recursive: true });
        const [view] = control().list();
        expect(view?.games[0]?.sources).toEqual([
            { label: 'Steam copy', folder: '~/ROMs/g', blocked: false },
            { label: 'Steam copy', folder: '~/Games/g', blocked: false },
        ]);
    });

    describe('the folders offered for an input', () => {
        const put = (folder: string, file: string) => {
            fs.mkdirSync(path.join(home, folder), { recursive: true });
            fs.writeFileSync(path.join(home, folder, file), 'x');
        };
        const roms = {
            label: 'ROM',
            folders: ['~/Emulation/n64', '~/ROMs/n64'],
            extensions: ['.z64', '.n64'],
        };

        /* EmuDeck's ~/Emulation/roms/n64 holds only placeholder .txt files, ahead of the folder
         * with the ROMs: the PC listed both under one name and built from the empty one first
         * (the maintainer, 2026-12-10) */
        /* SETTINGS-10 */
        it('offers only folders holding a file the input takes, and builds from the first of them', () => {
            put('Emulation/n64', 'systeminfo.txt');
            put('ROMs/n64', 'Game.Z64');
            expect(offeredFolders(roms, pcFolders())).toEqual(['~/ROMs/n64']);
            const game = { id: 'g', title: 'G', inputs: [roms], downloads: [], builds: [] };
            expect(offeredInputs(game, pcFolders())).toMatchObject({
                dir: fs.realpathSync(path.join(home, 'ROMs/n64')),
            });
        });

        /* SETTINGS-10 */
        it('with no such file anywhere yet, offers every folder that exists', () => {
            put('Emulation/n64', 'systeminfo.txt');
            fs.mkdirSync(path.join(home, 'ROMs/n64'), { recursive: true });
            expect(offeredFolders(roms, pcFolders())).toEqual(['~/Emulation/n64', '~/ROMs/n64']);
        });

        it('without extensions, a folder holding any file is preferred to an empty one', () => {
            fs.mkdirSync(path.join(home, 'Emulation/n64'), { recursive: true });
            put('ROMs/n64', 'anything.bin');
            expect(offeredFolders({ label: 'Files', folders: roms.folders }, pcFolders())).toEqual([
                '~/ROMs/n64',
            ]);
        });
    });

    it("switching live reading off saves it and drops that plugin's memory sources", () => {
        const seen: PinnedSource[][] = [];
        const c = control({ onLiveSources: s => seen.push(s) });
        expect(c.setFeature('demo', 'live', false)).toBeNull();
        expect(seen.at(-1)).toEqual([]);
        expect(control().liveSources()).toEqual([]);
        expect(control().list()[0]?.features.live.on).toBe(false);
        expect(c.setFeature('nope', 'live', false)).toMatch(/no plugin/);
    });

    it('SETTINGS-177: a damaged plugins.json is sent as switchesProblem, reads every switch off and refuses a change', () => {
        expect(control().listing().switchesProblem).toBeNull();
        fs.writeFileSync(path.join(home, '.config', 'plugins.json'), '{nope');
        const c = control();
        expect(c.listing().switchesProblem).toBe(SWITCHES_UNUSABLE);
        expect(c.list()[0]?.features.live.on).toBe(false);
        expect(c.list()[0]?.features.assets.on).toBe(false);
        expect(c.setFeature('demo', 'live', true)).toBe(SWITCHES_UNUSABLE);
        expect(fs.readFileSync(path.join(home, '.config', 'plugins.json'), 'utf8')).toBe('{nope');
    });

    it('SETTINGS-177, 266: once the store exists a damaged plugins.json is moot: no banner, and the store decides', () => {
        expect(control().setFeature('demo', 'live', false)).toBeNull();
        fs.writeFileSync(path.join(home, '.config', 'plugins.json'), '{nope');
        const c = control();
        expect(c.listing().switchesProblem).toBeNull();
        expect(c.list()[0]?.features.live.on).toBe(false);
        expect(c.setFeature('demo', 'live', true)).toBeNull();
        expect(c.list()[0]?.features.live.on).toBe(true);
    });

    it("SETTINGS-73: blocking a game drops its memory source for every reader, and only that game's", () => {
        const seen: PinnedSource[][] = [];
        const c = control({ onLiveSources: s => seen.push(s) });
        expect(c.liveSources().map(s => s.gameId)).toEqual(['g']);
        expect(c.setGameBlocked('g', true)).toBeNull();
        expect(seen.at(-1)).toEqual([]);
        /* kept: a new control (a restart, the wrapper) sees it; the plugin's switch is untouched */
        expect(control().liveSources()).toEqual([]);
        expect(control().list()[0]?.features.live.on).toBe(true);
        expect(control().list()[0]?.games[0]?.blocked).toBe(true);
        expect(c.blockedSources().map(s => s.gameId)).toEqual(['g']);
        expect(c.setGameBlocked('g', false)).toBeNull();
        expect(seen.at(-1)?.map(s => s.gameId)).toEqual(['g']);
        expect(control().list()[0]?.games[0]?.blocked).toBe(false);
    });

    it("SETTINGS-267: a game's live switch takes only its source out, and the old plugin switch writes each game's", () => {
        const seen: PinnedSource[][] = [];
        const c = control({ onLiveSources: s => seen.push(s) });
        expect(c.permissions.setLive('g', false)).toBeNull();
        expect(seen.at(-1)).toEqual([]);
        /* the plugin's old switch reads off while every game of it is, and a restart keeps it */
        expect(control().list()[0]?.features.live.on).toBe(false);
        expect(control().liveSources()).toEqual([]);
        expect(c.setFeature('demo', 'live', true)).toBeNull();
        expect(seen.at(-1)?.map(s => s.gameId)).toEqual(['g']);
        expect(control().list()[0]?.features.live.on).toBe(true);
    });

    it('SETTINGS-270: a plugin switched off in the old file reads nothing from the start, as each game', () => {
        fs.mkdirSync(path.join(home, '.config'), { recursive: true });
        fs.writeFileSync(
            path.join(home, '.config', 'plugins.json'),
            JSON.stringify({ off: { demo: ['live'] } }),
        );
        const c = control();
        expect(c.liveSources()).toEqual([]);
        expect(c.list()[0]?.features.live.on).toBe(false);
        const store = JSON.parse(
            fs.readFileSync(path.join(home, '.config', 'permissions.json'), 'utf8'),
        );
        expect(store.games.g).toEqual({ read: true, live: false, filesAgain: false });
        /* the hold stays, so a game a later version adds is off too (SETTINGS-298) */
        expect(store.held).toEqual({ demo: ['live'] });
    });

    it('SETTINGS-77: blocking a game no plugin offers is refused', () => {
        const c = control();
        expect(c.setGameBlocked('nobody', true)).toMatch(/nothing offers that game/);
        expect(c.list()[0]?.games[0]?.blocked).toBe(false);
    });

    it('SETTINGS-78: a damaged block file reads nothing, builds nothing and says so', () => {
        fs.mkdirSync(path.join(home, 'Games/g'), { recursive: true });
        const c = control();
        c.setFeature('demo', 'assets', true);
        fs.writeFileSync(path.join(home, '.config', 'reading-blocks.json'), '{broken');
        expect(c.liveSources()).toEqual([]);
        expect(c.blockedSources().map(s => s.gameId)).toEqual(['g']);
        expect(c.startJob('g', '~/Games/g')).toMatch(/can't read what you blocked/i);
        expect(c.setGameBlocked('g', false)).toMatch(/can't read what you blocked/i);
        const view = c.list()[0]?.games[0];
        expect(view?.blocked).toBe(true);
        expect(view?.sources.every(s => s.blocked)).toBe(true);
    });

    it('SETTINGS-76: a blocked folder is refused at build start; the other folder and live reading are not', () => {
        fs.mkdirSync(path.join(home, 'Games/g'), { recursive: true });
        fs.mkdirSync(path.join(home, 'ROMs/g'), { recursive: true });
        const c = control();
        c.setFeature('demo', 'assets', true);
        expect(c.setFolderBlocked('~/Games/g', true)).toBeNull();
        const game = c.list()[0]?.games[0];
        expect(game?.sources.map(s => [s.folder, s.blocked])).toEqual([
            ['~/ROMs/g', false],
            ['~/Games/g', true],
        ]);
        expect(c.startJob('g', '~/Games/g')).toMatch(/blocked in Settings/);
        expect(c.currentJob()).toBeNull();
        expect(c.liveSources().map(s => s.gameId)).toEqual(['g']);
        expect(c.startJob('g', '~/ROMs/g')).toBeNull();
    });

    it('SETTINGS-672: a game whose maps are held shows every folder blocked on its page, as Permissions does, and a build is refused for the same reason', () => {
        fs.mkdirSync(path.join(home, 'Games/g'), { recursive: true });
        fs.mkdirSync(path.join(home, 'ROMs/g'), { recursive: true });
        const c = control();
        c.setFeature('demo', 'assets', true);
        /* the hold is kept, and a folder the player never switched off (one that turned up later) */
        fs.writeFileSync(
            path.join(home, '.config', 'permissions.json'),
            JSON.stringify({ version: 1, games: {}, held: {}, noMaps: ['g'] }),
        );
        const game = c.list()[0]?.games[0];
        expect(game?.sources.map(s => [s.folder, s.blocked])).toEqual([
            ['~/ROMs/g', true],
            ['~/Games/g', true],
        ]);
        expect(c.startJob('g', '~/ROMs/g')).toMatch(/folders are off in Permissions/);
        /* a plugin's old maps switch standing held is the same */
        fs.writeFileSync(
            path.join(home, '.config', 'permissions.json'),
            JSON.stringify({ version: 1, games: {}, held: { demo: ['assets'] } }),
        );
        expect(c.list()[0]?.games[0]?.sources.map(s => s.blocked)).toEqual([true, true]);
    });

    it('SETTINGS-76: a folder offered under another name that leads to a blocked folder is blocked too', () => {
        fs.mkdirSync(path.join(home, 'Games/g'), { recursive: true });
        /* a junction needs no rights on Windows; elsewhere it is a plain link */
        fs.mkdirSync(path.join(home, 'ROMs'), { recursive: true });
        fs.symlinkSync(path.join(home, 'Games/g'), path.join(home, 'ROMs/g'), 'junction');
        const c = control();
        c.setFeature('demo', 'assets', true);
        expect(c.setFolderBlocked('~/Games/g', true)).toBeNull();
        const game = c.list()[0]?.games[0];
        expect(game?.sources.map(s => [s.folder, s.blocked])).toEqual([
            ['~/ROMs/g', true],
            ['~/Games/g', true],
        ]);
        /* blocking the plugin's last folder also stands as the hold (SETTINGS-599) */
        expect(c.startJob('g', '~/ROMs/g')).toMatch(
            /blocked in Settings|folders are off in Permissions/,
        );
    });

    it('SETTINGS-76: only a folder the cog offers can be blocked', () => {
        fs.mkdirSync(path.join(home, 'Games/g'), { recursive: true });
        const c = control();
        expect(c.setFolderBlocked('/etc', true)).toMatch(/nothing offers that folder/);
        expect(c.setFolderBlocked('~/roms/missing', true)).toMatch(/nothing offers that folder/);
    });

    it('SETTINGS-79: a block on what no plugin offers now is listed, to be allowed', () => {
        fs.mkdirSync(path.join(home, 'Games/g'), { recursive: true });
        const c = control();
        c.setGameBlocked('g', true);
        c.setFolderBlocked('~/Games/g', true);
        /* a hand edit: a game blocked that no plugin offers, and a folder (games are per game now) */
        const off = { read: false, live: true, filesAgain: false };
        fs.writeFileSync(
            path.join(home, '.config', 'permissions.json'),
            JSON.stringify({ version: 1, games: { g: off, gone: off }, held: {} }),
        );
        fs.writeFileSync(
            path.join(home, '.config', 'reading-blocks.json'),
            JSON.stringify({ games: [], folders: ['~/Games/g', '~/Games/gone'] }),
        );
        const view = routeBlocks(c);
        expect(view).toEqual({ problem: null, games: ['gone'], folders: ['~/Games/gone'] });
        expect(c.setGameBlocked('gone', false)).toBeNull();
        expect(c.setFolderBlocked('~/Games/gone', false)).toBeNull();
        expect(routeBlocks(c)).toEqual({ problem: null, games: [], folders: [] });
    });

    it('SETTINGS-71: lists each game being read with its program, build, way, plugin and start', () => {
        const since = Date.UTC(2026, 11, 20, 14, 2);
        const c = control({
            reading: () => ({
                records: [
                    {
                        gameId: 'g',
                        program: 'game.elf',
                        pid: 4123,
                        buildId: 'abcdef0123456789',
                        how: 'launch wrapper',
                        since,
                    },
                ],
                activeGame: 'g',
            }),
        });
        expect(c.listing().reading).toEqual([
            {
                gameId: 'g',
                game: 'Game',
                known: true,
                program: 'game.elf',
                pid: 4123,
                build: 'abcdef01',
                how: 'launch wrapper',
                plugin: { name: 'Demo plugin', version: '1.0.0' },
                since: '2026-12-20T14:02:00.000Z',
            },
        ]);
    });

    it('SETTINGS-71: a game whose state arrives with no reader record is listed as unknown, never left out', () => {
        const c = control({ reading: () => ({ records: [], activeGame: 'g' }) });
        expect(c.listing().reading).toEqual([
            {
                gameId: 'g',
                game: 'Game',
                known: false,
                program: null,
                pid: null,
                build: null,
                how: null,
                plugin: { name: 'Demo plugin', version: '1.0.0' },
                since: null,
            },
        ]);
        expect(control().listing().reading).toEqual([]);
    });

    it('SETTINGS-77: the block routes keep an offered game, and refuse another with the reason', async () => {
        const c = control();
        const server = routeServer(c.routes());
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        const post = (route: string, body: object) =>
            fetch(`http://127.0.0.1:${port}/api/plugins/${route}`, {
                method: 'POST',
                body: JSON.stringify(body),
            });
        try {
            expect((await post('block-game', { gameId: 'g', blocked: true })).status).toBe(200);
            expect(c.list()[0]?.games[0]?.blocked).toBe(true);
            const refused = await post('block-game', { gameId: 'nobody', blocked: true });
            expect(refused.status).toBe(409);
            expect(await refused.json()).toEqual({ error: 'nothing offers that game' });
            expect((await post('block-folder', { folder: '/etc', blocked: true })).status).toBe(
                409,
            );
            expect((await post('block-game', { gameId: 'g' })).status).toBe(400);
        } finally {
            server.close();
        }
    });

    it('refuses a job from a folder it did not offer, or with map building off', () => {
        fs.mkdirSync(path.join(home, 'Games/g'), { recursive: true });
        const c = control();
        expect(c.startJob('g', '/etc')).toMatch(/not offered/);
        expect(c.startJob('g', '~/roms/missing')).toMatch(/not offered/);
        expect(c.startJob('other', '~/Games/g')).toMatch(/nothing extracts/);
        c.setFeature('demo', 'assets', false);
        /* the old switch off also stands as a hold, so the refusal is the hold's (SETTINGS-286, 287) */
        expect(c.startJob('g', '~/Games/g')).toMatch(/folders are off in Permissions/);
    });

    it('SETTINGS-43: re-checks the folder as a job starts: one now linked to ~/.ssh is refused', () => {
        fs.mkdirSync(path.join(home, '.ssh'));
        fs.mkdirSync(path.join(home, 'Games'));
        fs.symlinkSync(path.join(home, '.ssh'), path.join(home, 'Games/g'));
        const c = control();
        c.setFeature('demo', 'assets', true);
        expect(c.startJob('g', '~/Games/g')).toBe(
            "asks to read ~/Games/g, a link to ~/.ssh: that's your SSH keys",
        );
        expect(c.currentJob()).toBeNull();
    });

    it('SETTINGS-43: lists a folder linked to an SD card as not offered, with why, and builds none from it', () => {
        const sd = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-media-'));
        try {
            fs.writeFileSync(path.join(sd, 'game.z64'), 'x');
            fs.mkdirSync(path.join(home, 'Games'));
            fs.symlinkSync(sd, path.join(home, 'Games/g'));
            const c = control();
            c.setFeature('demo', 'assets', true);
            const game = c.list()[0]?.games[0];
            expect(game?.sources).toEqual([]);
            expect(game?.unoffered).toEqual([
                {
                    folder: '~/Games/g',
                    reason: expect.stringMatching(
                        /^asks to read ~\/Games\/g, a link to .*gs-media-.*: not a game folder/,
                    ),
                },
            ]);
            expect(c.startJob('g', '~/Games/g')).toMatch(/not a game folder/);
            /* the plugin itself stays: its live reading is untouched */
            expect(c.liveSources().map(s => s.gameId)).toEqual(['g']);
        } finally {
            fs.rmSync(sd, { recursive: true, force: true });
        }
    });

    it('answers a body that is not JSON with 400, and an action that throws with 500 and a log line', async () => {
        const logged: string[] = [];
        const c = control({
            log: line => logged.push(line),
            refreshFolders: () => Promise.reject(new Error('the disk is gone')),
        });
        const server = routeServer(c.routes());
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        const post = (path: string, body: string) =>
            fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', body });
        try {
            const notJson = await post('/api/plugins/feature', '{"pluginId":');
            expect(notJson.status).toBe(400);
            expect(logged).toEqual([]);
            const threw = await post(
                '/api/jobs/start',
                JSON.stringify({ gameId: 'g', folder: '~/Games/g' }),
            );
            expect(threw.status).toBe(500);
            expect(await threw.json()).toEqual({ error: 'the disk is gone' });
            expect(logged).toEqual(['[plugins] the disk is gone']);
        } finally {
            await new Promise(r => server.close(r));
        }
    });

    it("serves the list to anyone, and takes changes from any page but another site's", async () => {
        const c = control();
        const server = routeServer(c.routes());
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        const url = (p: string) => `http://127.0.0.1:${port}${p}`;
        const post = (body: object, headers: Record<string, string> = {}) =>
            fetch(url('/api/plugins/feature'), {
                method: 'POST',
                headers,
                body: JSON.stringify(body),
            });
        try {
            const list = await fetch(url('/api/plugins'));
            expect(list.status).toBe(200);
            const body: unknown = await list.json();
            const listed = PluginsResponseSchema.parse(body);
            expect(listed.refused).toEqual([
                { name: 'other', version: '1.0.0', reason: 'demo already provides g' },
            ]);
            const off = { pluginId: 'demo', feature: 'live', on: false };
            expect((await post(off, { origin: 'http://evil.example' })).status).toBe(403);
            expect((await post({ pluginId: 'demo', feature: 'nonsense', on: false })).status).toBe(
                400,
            );
            expect((await post({ pluginId: 'demo', feature: 'live', on: false })).status).toBe(200);
            expect(c.list()[0]?.features.live.on).toBe(false);
        } finally {
            server.close();
        }
    });
});

describe('PluginControl: the address a plugin was added from', () => {
    const ADDRESS = 'https://example.test/m.json?token=SECRET123';
    const installed = {
        url: ADDRESS,
        updates: true,
        autoUpdate: false,
        previous: null,
        update: null,
        checkError: `${ADDRESS}: HTTP 404`,
        index: null,
    };
    const withLink = () =>
        control({
            install: {
                installer: {
                    info: () => installed,
                    knownList: () => [],
                    wanted: () => ({}),
                    damaged: null,
                } as unknown as PluginInstaller,
                routes: { routes: () => [] } as unknown as InstallRoutes,
            },
        });
    const answer = async (paired: boolean) => {
        const server = routeServer(withLink().routes(() => paired));
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        try {
            const port = (server.address() as { port: number }).port;
            return await (await fetch(`http://127.0.0.1:${port}/api/plugins`)).text();
        } finally {
            await new Promise(r => server.close(r));
        }
    };

    it('SETTINGS-360: a device that is not paired is told neither the address nor a word made from it, only that it was added by link and a check failed', async () => {
        const text = await answer(false);
        expect(text).not.toContain('SECRET123');
        expect(text).not.toContain('example.test');
        const [plugin] = PluginsResponseSchema.parse(JSON.parse(text)).plugins;
        expect(plugin?.installed).toMatchObject({ url: '', updates: true });
        expect(plugin?.installed?.checkError).toBe('The last update check failed');
    });

    it("SETTINGS-360: a paired device, and the PC itself, are told the address and the check's own words", async () => {
        const text = await answer(true);
        const [plugin] = PluginsResponseSchema.parse(JSON.parse(text)).plugins;
        expect(plugin?.installed?.url).toBe(ADDRESS);
        expect(plugin?.installed?.checkError).toBe(`${ADDRESS}: HTTP 404`);
    });
});

describe('PluginControl: the files a plugin reads', () => {
    const GRANTS = [
        { folder: '~/roms/missing', pattern: '*' },
        { folder: '~/ROMs/g', pattern: '*' },
        { folder: '~/Games/g', pattern: '*' },
    ];
    const grantsFile = () => path.join(home, '.config', 'plugin-files.json');

    it('FILES-06, FILES-11: the card lists every folder the manifest names, on this PC or not', () => {
        const [view] = control({ filesAccepted: false }).list(undefined, true);
        expect(view?.files).toEqual({
            lines: [
                { folder: '~/roms/missing', files: 'every file' },
                { folder: '~/ROMs/g', files: 'every file' },
                { folder: '~/Games/g', files: 'every file' },
            ],
            grants: GRANTS,
            accepted: false,
            problem: null,
            /* none of the three exists in this test's home: said by the PC (FIRSTRUN-95) */
            places: ['~/roms/missing', '~/ROMs/g', '~/Games/g'].map(folder => ({
                folder,
                sub: null,
                files: ['*'],
                here: false,
            })),
        });
    });

    it('FILES-09, FILES-13: no build starts until the player accepts, then it does', async () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        const c = control({ filesAccepted: false });
        expect(c.startJob('g', '~/Games/g')).toBe(REVIEW_FIRST);
        expect(c.currentJob()).toBeNull();
        expect(c.acceptFiles('demo', GRANTS)).toBeNull();
        expect(c.list()[0]?.files.accepted).toBe(true);
        expect(c.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(c.currentJob()?.state).toBe('done');
    });

    it('MAP-119: a job says whether maps from an earlier build stood when it began', async () => {
        const first = await finishedJob(control());
        expect(first?.earlierMaps).toBe(false);
        fs.mkdirSync(path.join(home, 'local-assets', 'g'), { recursive: true });
        fs.writeFileSync(path.join(home, 'local-assets', 'g', 'manifest.json'), '{}');
        const second = await finishedJob(control());
        expect(second?.earlierMaps).toBe(true);
    });

    it('SETTINGS-276: after Remove permissions the next build asks for the files again, until they are agreed', () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        const c = control();
        expect(c.permissions.remove('g')).toBeNull();
        /* the question is worded for the game, and answered for that game only (SETTINGS-292) */
        expect(c.startJob('g', '~/Games/g')).toBe(reviewAgain('Game'));
        expect(c.acceptFiles('demo', GRANTS)).toBeNull();
        expect(c.startJob('g', '~/Games/g')).toBe(reviewAgain('Game'));
        expect(c.acceptFiles('demo', GRANTS, 'g')).toBeNull();
        expect(c.startJob('g', '~/Games/g')).toBeNull();
    });

    it('FILES-09: a grant left out of the yes still holds the build', () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        const c = control({ filesAccepted: false });
        expect(c.acceptFiles('demo', GRANTS.slice(1))).toBeNull();
        expect(c.startJob('g', '~/Games/g')).toBe(REVIEW_FIRST);
    });

    it('FILES-11: map building turned on asks first; off never asks', () => {
        const c = control({ filesAccepted: false });
        expect(c.setFeature('demo', 'assets', false)).toBeNull();
        expect(c.setFeature('demo', 'assets', true)).toBe(REVIEW_FIRST);
        expect(c.list()[0]?.features.assets.on).toBe(false);
        expect(c.acceptFiles('demo', GRANTS)).toBeNull();
        expect(c.setFeature('demo', 'assets', true)).toBeNull();
        expect(c.list()[0]?.features.assets.on).toBe(true);
    });

    it('FILES-08: a yes carrying a grant the manifest no longer pairs records nothing', () => {
        const c = control({ filesAccepted: false });
        const stale = [...GRANTS, { folder: '~/Games/g', pattern: '*.old' }];
        expect(c.acceptFiles('demo', stale)).toBe(PLUGIN_CHANGED);
        expect(fs.existsSync(grantsFile())).toBe(false);
        expect(c.acceptFiles('other', GRANTS)).toBe('no plugin other');
    });

    it.each([
        ['damaged', '{ "accepted": [] }', GRANTS_DAMAGED],
        ['not JSON', '{', GRANTS_DAMAGED],
    ])(
        'FILES-07: a %s record stops every build with a fixed reason, and a yes leaves it be',
        (_name, text, reason) => {
            fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
            fs.mkdirSync(path.dirname(grantsFile()), { recursive: true });
            fs.writeFileSync(grantsFile(), text);
            const logged: string[] = [];
            const c = control({ filesAccepted: false, log: line => logged.push(line) });
            expect(c.startJob('g', '~/Games/g')).toBe(reason);
            c.list();
            /* the path and the parser's text go to the log, once however often it's read */
            expect(logged).toHaveLength(1);
            expect(logged[0]).toContain(grantsFile());
            expect(c.acceptFiles('demo', GRANTS)).toBe(reason);
            expect(fs.readFileSync(grantsFile(), 'utf8')).toBe(text);
            expect(c.list()[0]?.files).toMatchObject({ accepted: false, problem: reason });
            /* fixed, then damaged the same way again: said again */
            fs.writeFileSync(grantsFile(), '{ "accepted": {} }');
            c.list();
            fs.writeFileSync(grantsFile(), text);
            c.list();
            expect(logged).toHaveLength(2);
        },
    );

    it("FILES-07: a record that can't be read stops builds too", () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        fs.mkdirSync(grantsFile(), { recursive: true });
        const c = control({ filesAccepted: false });
        expect(c.startJob('g', '~/Games/g')).toBe(GRANTS_UNREADABLE);
        expect(c.acceptFiles('demo', GRANTS)).toBe(GRANTS_UNREADABLE);
    });

    it('FILES-07: a yes adds to what was allowed before, never replaces it', () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        const c = control({ filesAccepted: false });
        expect(c.acceptFiles('demo', GRANTS.slice(0, 1))).toBeNull();
        expect(c.acceptFiles('demo', GRANTS.slice(1))).toBeNull();
        expect(c.startJob('g', '~/Games/g')).toBeNull();
    });

    it("FILES-07: a yes that can't be saved says so in fixed words, the path to the log", () => {
        const logged: string[] = [];
        const c = control({ filesAccepted: false, log: line => logged.push(line) });
        const dir = path.dirname(grantsFile());
        fs.mkdirSync(dir, { recursive: true });
        fs.chmodSync(dir, 0o500);
        try {
            expect(c.acceptFiles('demo', GRANTS)).toBe(GRANTS_UNWRITABLE);
        } finally {
            fs.chmodSync(dir, 0o700);
        }
        expect(logged.join('\n')).toContain(dir);
        expect(c.list()[0]?.files.accepted).toBe(false);
    });

    it('FILES-08: the yes is a POST from the own page, carrying the grants shown', async () => {
        const c = control({ filesAccepted: false });
        const server = routeServer(c.routes());
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        const post = (body: unknown, headers: Record<string, string> = {}) =>
            fetch(`http://127.0.0.1:${port}/api/plugins/files`, {
                method: 'POST',
                headers,
                body: JSON.stringify(body),
            });
        try {
            const yes = { pluginId: 'demo', grants: GRANTS };
            expect((await post(yes, { origin: 'http://evil.example' })).status).toBe(403);
            expect(c.list()[0]?.files.accepted).toBe(false);
            expect((await post({ pluginId: 'demo', grants: [{ folder: 1 }] })).status).toBe(400);
            expect(
                (
                    await post({
                        ...yes,
                        grants: GRANTS.slice(0, 1).concat({ folder: '~/x', pattern: '*' }),
                    })
                ).status,
            ).toBe(409);
            /* a large plugin's yes is past the other routes' limit (shipofharkinian's is about
             * 1.5 kB): it is read whole and judged, not refused as too large */
            const padded = { ...yes, grants: [...GRANTS, ...Array(60).fill(GRANTS[0])] };
            expect(JSON.stringify(padded).length).toBeGreaterThan(2000);
            expect((await post(padded)).status).toBe(200);
            expect((await post(yes)).status).toBe(200);
            expect(c.list()[0]?.files.accepted).toBe(true);
        } finally {
            server.close();
        }
    });
});

describe("PluginControl while the system can't say where the player's own files are", () => {
    const CANT_TELL = cantTellText('it took too long');

    it('FILES-19: says so once in the listing, offers no folder and builds nothing', async () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        const c = control({
            gameFolders: () => ({ ...pcFolders(), buildFoldersProblem: CANT_TELL }),
        });
        c.setFeature('demo', 'assets', true);
        expect(c.startJob('g', '~/Games/g')).toBe(CANT_TELL);
        expect(c.currentJob()).toBeNull();
        const server = routeServer(c.routes());
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        try {
            const body = PluginsResponseSchema.parse(
                await (await fetch(`http://127.0.0.1:${port}/api/plugins`)).json(),
            );
            expect(body.foldersError).toBe(CANT_TELL);
            expect(body.plugins[0]?.games[0]).toMatchObject({ sources: [], unoffered: [] });
            /* the plugin is still there, its switches as they were */
            expect(body.plugins[0]?.features.assets.on).toBe(true);
        } finally {
            server.close();
        }
        expect(control().list()[0]?.games[0]?.sources).not.toEqual([]);
    });

    it('FILES-19: the listing asks again while there is no answer, and offers folders once there is', async () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        let problem: string | null = CANT_TELL;
        let asked = 0;
        const host = { ...posixHost, buildFoldersProblem: () => problem };
        const c = control({
            gameFolders: () => ({ ...pcFolders(), host, buildFoldersProblem: problem }),
            refreshFolders: () => {
                asked++;
                problem = null;
                return Promise.resolve();
            },
        });
        const server = routeServer(c.routes());
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        const look = async () =>
            PluginsResponseSchema.parse(
                await (await fetch(`http://127.0.0.1:${port}/api/plugins`)).json(),
            );
        try {
            expect((await look()).foldersError).toBe(CANT_TELL);
            expect(asked).toBe(1);
            const again = await look();
            expect(again.foldersError).toBeNull();
            expect(again.plugins[0]?.games[0]?.sources).not.toEqual([]);
            /* with an answer, the listing asks nothing */
            expect(asked).toBe(1);
        } finally {
            server.close();
        }
    });

    it('FILES-19: a build asks again first, and starts once there is an answer', async () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        let problem: string | null = CANT_TELL;
        const asked: string[] = [];
        const c = control({
            gameFolders: () => ({ ...pcFolders(), buildFoldersProblem: problem }),
            refreshFolders: async () => {
                asked.push('refresh');
                await settle();
                problem = answers.shift() ?? null;
            },
        });
        const answers: Array<string | null> = [CANT_TELL, null];
        c.setFeature('demo', 'assets', true);
        const server = routeServer(c.routes());
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        const start = () =>
            fetch(`http://127.0.0.1:${port}/api/jobs/start`, {
                method: 'POST',
                body: JSON.stringify({ gameId: 'g', folder: '~/Games/g' }),
            });
        try {
            const refused = await start();
            expect(refused.status).toBe(409);
            expect(await refused.json()).toEqual({ error: CANT_TELL });
            expect((await start()).status).toBe(200);
            expect(asked).toEqual(['refresh', 'refresh']);
            expect(c.currentJob()).toMatchObject({ gameId: 'g' });
        } finally {
            server.close();
        }
    });
});

describe('PluginControl maps status', () => {
    const outDir = () => path.join(home, 'local-assets', 'g');
    const WHOLE = { outcome: 'done', built: 1, replacedAll: true } as const;
    const OLDER_CODE = { ...ASSET_CODE, version: '0.9.0', sha256: 'e'.repeat(64) };

    it('is listed with each game', () => {
        const c = control();
        expect(c.list()[0]?.games[0]?.maps).toEqual({ state: 'none' });
        fs.mkdirSync(outDir(), { recursive: true });
        recordRun(outDir(), WHOLE, ASSET_CODE, new Date(0));
        expect(c.list()[0]?.games[0]?.maps).toEqual({
            state: 'built',
            at: new Date(0).toISOString(),
            code: { state: 'current' },
        });
    });

    it("SETTINGS-45: is compared with the installed plugin's asset code", () => {
        fs.mkdirSync(outDir(), { recursive: true });
        recordRun(outDir(), WHOLE, OLDER_CODE, new Date(0));
        expect(control().list()[0]?.games[0]?.maps).toMatchObject({
            code: {
                state: 'older',
                builtWith: { pluginId: 'demo', name: 'Demo plugin', version: '0.9.0' },
            },
        });
    });

    it("MAP-17: is served for the Map with the game's plugin; another id is not found", async () => {
        fs.mkdirSync(outDir(), { recursive: true });
        recordRun(outDir(), WHOLE, OLDER_CODE, new Date(0));
        const server = routeServer(control().routes());
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        const get = (p: string) => fetch(`http://127.0.0.1:${port}${p}`);
        try {
            const ok = await get('/api/maps-built/g');
            expect(ok.status).toBe(200);
            expect(MapsBuiltResponseSchema.parse(await ok.json())).toEqual({
                plugin: { pluginId: 'demo', name: 'Demo plugin', version: '1.0.0' },
                maps: {
                    state: 'built',
                    at: new Date(0).toISOString(),
                    code: {
                        state: 'older',
                        builtWith: { pluginId: 'demo', name: 'Demo plugin', version: '0.9.0' },
                    },
                },
            });
            for (const bad of ['/api/maps-built/other', '/api/maps-built/..%2Fg'])
                expect((await get(bad)).status).toBe(404);
        } finally {
            server.close();
        }
    });
});

describe("a plugin's third-party notices", () => {
    it('SETTINGS-20: are flagged in the list and served for Settings → About; another file never is', async () => {
        const dir = path.join(home, 'plugins', 'demo');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
            path.join(dir, 'THIRD_PARTY_NOTICES.md'),
            '# Notices\nFacts from a decomp.',
        );
        fs.writeFileSync(path.join(home, 'plugins', 'secret.txt'), 'not for the page');
        const c = control();
        const next = loaded();
        const plugin = next.plugins[0];
        if (!plugin) throw new Error('fixture has no plugin');
        c.setLoaded({ ...next, plugins: [{ ...plugin, dir }] });
        expect(c.list()[0]?.notices).toBe(true);
        const server = routeServer(c.routes());
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        const get = (p: string) => fetch(`http://127.0.0.1:${port}${p}`);
        try {
            const ok = await get('/api/plugin-notices/demo');
            expect(ok.status).toBe(200);
            expect(await ok.text()).toBe('# Notices\nFacts from a decomp.');
            for (const bad of ['/api/plugin-notices/other', '/api/plugin-notices/..%2Fsecret.txt'])
                expect((await get(bad)).status).toBe(404);
        } finally {
            server.close();
        }
    });

    it('are not served through a symlink that leads out of the plugin (L6)', async () => {
        const dir = path.join(home, 'plugins', 'demo');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(home, 'config.json'), '{"token":"secret"}');
        fs.symlinkSync(path.join(home, 'config.json'), path.join(dir, 'THIRD_PARTY_NOTICES.md'));
        const c = control();
        const next = loaded();
        const plugin = next.plugins[0];
        if (!plugin) throw new Error('fixture has no plugin');
        c.setLoaded({ ...next, plugins: [{ ...plugin, dir }] });
        expect(c.list()[0]?.notices).toBe(false);
        const server = routeServer(c.routes());
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        try {
            const res = await fetch(`http://127.0.0.1:${port}/api/plugin-notices/demo`);
            expect(res.status).toBe(404);
            expect(await res.text()).not.toMatch(/secret/);
        } finally {
            server.close();
        }
    });

    it.skipIf(process.getuid?.() === 0)(
        "are unflagged, said in the log, for a plugin whose folder can't be read; the list still answers",
        () => {
            const dir = path.join(home, 'plugins', 'demo');
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, 'THIRD_PARTY_NOTICES.md'), '# Notices');
            const lines: string[] = [];
            const c = control({ log: l => lines.push(l) });
            const next = loaded();
            const plugin = next.plugins[0];
            if (!plugin) throw new Error('fixture has no plugin');
            c.setLoaded({ ...next, plugins: [{ ...plugin, dir }] });
            fs.chmodSync(dir, 0o000);
            try {
                expect(c.list()[0]?.notices).toBe(false);
            } finally {
                fs.chmodSync(dir, 0o755);
            }
            expect(lines.join('\n')).toMatch(/demo: its notices can't be read \(EACCES/);
        },
    );

    it('SETTINGS-20: are not flagged for a plugin without the file', () => {
        expect(control().list()[0]?.notices).toBe(false);
    });
});

describe('PluginControl after a reload', () => {
    it('lists the reloaded plugins, the hidden presets, and hands on the live sources', async () => {
        const seen: string[][] = [];
        const c = control({ onLiveSources: s => seen.push(s.map(p => p.gameId)) });
        const next = loaded();
        const hiddenManifest = PluginManifestSchema.parse({
            ...next.plugins[0]?.manifest,
            id: 'hid',
            name: 'Hidden preset',
        });
        c.setLoaded({ ...next, sources: [], hidden: [{ manifest: hiddenManifest, dir: '/p' }] });
        expect(seen).toEqual([[]]);
        const server = routeServer(c.routes());
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        try {
            const body = PluginsResponseSchema.parse(
                await (await fetch(`http://127.0.0.1:${port}/api/plugins`)).json(),
            );
            /* FILES-11: Show asks about a hidden preset's files first, none accepted yet */
            expect(body.hidden).toEqual([
                {
                    id: 'hid',
                    name: 'Hidden preset',
                    version: '1.0.0',
                    files: expect.objectContaining({ accepted: false }),
                },
            ]);
            expect(body.hidden[0]?.files.lines.map(l => l.folder)).toEqual([
                '~/roms/missing',
                '~/ROMs/g',
                '~/Games/g',
            ]);
            expect(c.acceptFiles('hid', body.hidden[0]?.files.grants ?? [])).toBeNull();
            const again = PluginsResponseSchema.parse(
                await (await fetch(`http://127.0.0.1:${port}/api/plugins`)).json(),
            );
            expect(again.hidden[0]?.files.accepted).toBe(true);
            /* the other plugin's yes is kept */
            expect(c.list()[0]?.files.accepted).toBe(true);
            expect(body.plugins[0]?.installed).toBeNull();
            expect(body.installError).toBeNull();
        } finally {
            server.close();
        }
    });
});

describe('PluginControl jobs', () => {
    it("hands the job its game's registry manifest, from the plugin that carries it", async () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        const named: unknown[] = [];
        const c = new PluginControl({
            loaded: loaded(),
            fileGrants: grantsFor(path.join(home, '.config'), loaded()),
            downloads: noDownloads,
            blocks: new ReadingBlocks(path.join(home, '.config'), () => {}),
            reading: () => ({ records: [], activeGame: null }),
            coreVersion: '2.0.0',
            entryFile: '/not-run-by-these-tests',
            localAssetsDir: path.join(home, 'local-assets'),
            onLiveSources: () => {},
            onAssetsUpdated: () => {},
            log: () => {},
            gameFolders: () => pcFolders(),
            refreshFolders: () => Promise.resolve(),
            startAssetJob: (_entry, job) => {
                named.push(job.namedInputs);
                return { done: new Promise(() => {}), cancel: () => {} };
            },
        });
        c.setFeature('demo', 'assets', true);
        expect(c.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(named).toEqual([
            [
                {
                    path: '/plugins/demo/registry/games/g/manifest.json',
                    name: 'registry/manifest.json',
                },
            ],
        ]);
        expect(registryInputsFor(new Map(), 'g')).toEqual([]);
    });

    it('tracks the assets being built right now, across builder threads', async () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        const c = new PluginControl({
            loaded: loaded(),
            fileGrants: grantsFor(path.join(home, '.config'), loaded()),
            downloads: noDownloads,
            blocks: new ReadingBlocks(path.join(home, '.config'), () => {}),
            reading: () => ({ records: [], activeGame: null }),
            coreVersion: '2.0.0',
            entryFile: '/not-run-by-these-tests',
            localAssetsDir: path.join(home, 'local-assets'),
            onLiveSources: () => {},
            onAssetsUpdated: () => {},
            log: () => {},
            gameFolders: () => pcFolders(),
            refreshFolders: () => Promise.resolve(),
            /* a job still running: two assets taken, one of them finished */
            startAssetJob: (_entry, _job, hooks) => {
                hooks.onEvent({ kind: 'listed', total: 3, notes: [] });
                hooks.onEvent({ kind: 'started', id: 'a', label: 'A' });
                hooks.onEvent({ kind: 'started', id: 'b', label: 'B' });
                /* review fix: two assets with one label; finishing one keeps the other */
                hooks.onEvent({ kind: 'started', id: 'b2', label: 'B' });
                hooks.onEvent({
                    kind: 'built',
                    id: 'a',
                    label: 'A',
                    done: 1,
                    total: 3,
                    locations: [],
                    entries: 0,
                });
                hooks.onEvent({
                    kind: 'built',
                    id: 'b',
                    label: 'B',
                    done: 2,
                    total: 3,
                    locations: [],
                    entries: 0,
                });
                return { done: new Promise(() => {}), cancel: () => {} };
            },
        });
        c.setFeature('demo', 'assets', true);
        expect(c.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(c.currentJob()).toMatchObject({ done: 2, building: ['B'], current: 'B' });
    });

    it('MAP-51, MAP-52: the job is told the place the player is in, and a part that lands with a place is announced while the job still runs', async () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        const updated: string[] = [];
        const seen: unknown[] = [];
        const c = new PluginControl({
            loaded: loaded(),
            fileGrants: grantsFor(path.join(home, '.config'), loaded()),
            downloads: noDownloads,
            blocks: new ReadingBlocks(path.join(home, '.config'), () => {}),
            reading: () => ({ records: [], activeGame: null }),
            coreVersion: '2.0.0',
            entryFile: '/not-run-by-these-tests',
            localAssetsDir: path.join(home, 'local-assets'),
            onLiveSources: () => {},
            onAssetsUpdated: id => updated.push(id),
            currentLocation: id => (id === 'g' ? 'e1m1' : null),
            log: () => {},
            gameFolders: () => pcFolders(),
            refreshFolders: () => Promise.resolve(),
            /* a job that never ends: two parts through, only the second one wrote a place */
            startAssetJob: (_entry, job, hooks) => {
                seen.push(job.firstLocation);
                hooks.onEvent({ kind: 'listed', total: 3, notes: [] });
                hooks.onEvent({
                    kind: 'built',
                    id: 'a',
                    label: 'A',
                    done: 1,
                    total: 3,
                    locations: [],
                    entries: 0,
                });
                hooks.onEvent({
                    kind: 'built',
                    id: 'b',
                    label: 'B',
                    done: 2,
                    total: 3,
                    locations: ['e1m1'],
                    entries: 0,
                });
                /* ASSETS-74: told when the lists naming it are written, not when the part lands */
                updated.push('after-built');
                hooks.onEvent({ kind: 'listsWritten' });
                return { done: new Promise(() => {}), cancel: () => {} };
            },
        });
        c.setFeature('demo', 'assets', true);
        expect(c.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(seen).toEqual(['e1m1']);
        expect(c.currentJob()).toMatchObject({ state: 'running', done: 2 });
        expect(updated).toEqual(['after-built', 'g']);
    });

    it('MAP-140: a part that lists pictures but no place is announced while the job still runs, and one that lists nothing is not', async () => {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        const updated: string[] = [];
        const c = new PluginControl({
            loaded: loaded(),
            fileGrants: grantsFor(path.join(home, '.config'), loaded()),
            downloads: noDownloads,
            blocks: new ReadingBlocks(path.join(home, '.config'), () => {}),
            reading: () => ({ records: [], activeGame: null }),
            coreVersion: '2.0.0',
            entryFile: '/not-run-by-these-tests',
            localAssetsDir: path.join(home, 'local-assets'),
            onLiveSources: () => {},
            onAssetsUpdated: id => updated.push(id),
            log: () => {},
            gameFolders: () => pcFolders(),
            refreshFolders: () => Promise.resolve(),
            startAssetJob: (_entry, _job, hooks) => {
                hooks.onEvent({ kind: 'listed', total: 2, notes: [] });
                hooks.onEvent({
                    kind: 'built',
                    id: 'a',
                    label: 'A',
                    done: 1,
                    total: 2,
                    locations: [],
                    entries: 0,
                });
                updated.push('after-nothing');
                hooks.onEvent({
                    kind: 'built',
                    id: 'icons',
                    label: 'Icons',
                    done: 2,
                    total: 2,
                    locations: [],
                    entries: 3,
                });
                updated.push('after-icons');
                hooks.onEvent({ kind: 'listsWritten' });
                return { done: new Promise(() => {}), cancel: () => {} };
            },
        });
        c.setFeature('demo', 'assets', true);
        expect(c.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(updated).toEqual(['after-nothing', 'after-icons', 'g']);
    });

    it('announces new assets, and reports a cancelled run as cancelled', async () => {
        const updated: string[] = [];
        const nothing = {
            built: 0,
            upToDate: 3,
            failed: 0,
            cancelled: false,
            undeclaredPinCategories: [],
        };
        expect(
            await finishedJob(
                control({ result: nothing, onAssetsUpdated: id => updated.push(id) }),
            ),
        ).toMatchObject({ state: 'done' });
        expect(updated).toEqual([]);
        const cancelled = {
            built: 1,
            upToDate: 0,
            failed: 0,
            cancelled: true,
            undeclaredPinCategories: [],
        };
        expect(
            await finishedJob(
                control({ result: cancelled, onAssetsUpdated: id => updated.push(id) }),
            ),
        ).toMatchObject({ state: 'cancelled' });
        expect(updated).toEqual(['g']);
    });

    /* Regression: only a run that built something was announced, so a rerun that dropped a
     * location left screens and the daemon's objectives on the old manifest. */
    it('announces a run that built nothing but rewrote the locations, not one that left them', async () => {
        const updated: string[] = [];
        const nothing = {
            built: 0,
            upToDate: 3,
            failed: 0,
            cancelled: false,
            undeclaredPinCategories: [],
        };
        const writes = { 'manifest.json': '{"schemaVersion":1,"locations":{}}' };
        const run = () =>
            finishedJob(
                control({ result: nothing, writes, onAssetsUpdated: id => updated.push(id) }),
            );
        await run();
        expect(updated).toEqual(['g']);
        await run();
        expect(updated).toEqual(['g']);
    });

    /* review fix: a rebuild with every asset up to date that only recorded the code left the
     * Map saying an older version built the maps until the page reconnected */
    it('MAP-17: announces a run that built nothing but recorded which code built the maps', async () => {
        const updated: string[] = [];
        const nothing = {
            built: 0,
            upToDate: 3,
            failed: 0,
            cancelled: false,
            undeclaredPinCategories: [],
        };
        const writes = { '.last-build.json': '{"schemaVersion":1,"builtAt":null}' };
        const run = () =>
            finishedJob(
                control({ result: nothing, writes, onAssetsUpdated: id => updated.push(id) }),
            );
        await run();
        expect(updated).toEqual(['g']);
        await run();
        expect(updated).toEqual(['g']);
    });

    /* the cog reports a run with a failed asset the way extract-assets does (exit 1) */
    it('reports a run with a failed asset as failed, keeping what it built', async () => {
        const updated: string[] = [];
        const partial = {
            built: 31,
            upToDate: 0,
            failed: 2,
            cancelled: false,
            undeclaredPinCategories: [],
        };
        expect(
            await finishedJob(
                control({ result: partial, onAssetsUpdated: id => updated.push(id) }),
            ),
        ).toMatchObject({ state: 'failed' });
        expect(updated).toEqual(['g']);
    });
});

/* the plugin author's problem, not the player's: the map stands, the daemon's log says why */
describe('PluginControl pin categories', () => {
    it('logs pins in a category the pack does not declare, and the run is still done', async () => {
        const lines: string[] = [];
        const result = {
            built: 1,
            upToDate: 0,
            failed: 0,
            cancelled: false,
            undeclaredPinCategories: [
                { from: 'current' as const, line: 'g: 1 pin in category "x"' },
            ],
        };
        const c = control({ result, log: line => lines.push(line) });
        expect(await finishedJob(c)).toMatchObject({ state: 'done' });
        expect(lines.filter(l => !l.startsWith('[permissions]'))).toEqual([
            'pin category: g: 1 pin in category "x"',
        ]);
    });
});

/* "Closing the sandbox" item 2: files from the web come in through the core, per job */
describe('PluginControl jobs with downloads', () => {
    function withDownloads(fileFor: (d: { id: string }) => Promise<string>) {
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        const jobs: Array<{
            namedInputs: unknown;
            pinCategories: unknown;
            firstLocation?: string | null;
        }> = [];
        const fetched: string[] = [];
        const c = new PluginControl({
            loaded: loaded([SOURCE]),
            fileGrants: grantsFor(path.join(home, '.config'), loaded([SOURCE])),
            downloads: {
                fileFor: d => {
                    fetched.push(d.id);
                    return fileFor(d);
                },
            },
            blocks: new ReadingBlocks(path.join(home, '.config'), () => {}),
            reading: () => ({ records: [], activeGame: null }),
            coreVersion: '2.0.0',
            entryFile: '/not-run-by-these-tests',
            localAssetsDir: path.join(home, 'local-assets'),
            onLiveSources: () => {},
            onAssetsUpdated: () => {},
            log: () => {},
            gameFolders: () => pcFolders(),
            refreshFolders: () => Promise.resolve(),
            startAssetJob: (_entry, job) => {
                jobs.push({
                    namedInputs: job.namedInputs,
                    pinCategories: job.pinCategories,
                    firstLocation: job.firstLocation,
                });
                return {
                    done: Promise.resolve({
                        built: 1,
                        upToDate: 0,
                        failed: 0,
                        cancelled: false,
                        undeclaredPinCategories: [],
                    }),
                    cancel: () => {},
                };
            },
        });
        c.setFeature('demo', 'assets', true);
        return { c, jobs, fetched };
    }

    it('MAP-332: a place entered while the downloads are fetched is the one the job starts with', async () => {
        let release: (file: string) => void = () => {};
        const { c, jobs } = withDownloads(
            () => new Promise<string>(resolve => (release = resolve)),
        );
        c.list();
        expect(c.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        c.placeEntered('g', 'temple');
        release('/cache/bbbb');
        await settle();
        expect(jobs[0]?.firstLocation).toBe('temple');
    });

    it('fetches them only when a job starts, and hands each in as downloads/<id>', async () => {
        const { c, jobs, fetched } = withDownloads(() => Promise.resolve('/cache/bbbb'));
        c.list();
        expect(fetched).toEqual([]);
        expect(c.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(fetched).toEqual(['source']);
        expect(jobs).toEqual([
            {
                namedInputs: [
                    {
                        path: '/plugins/demo/registry/games/g/manifest.json',
                        name: 'registry/manifest.json',
                    },
                    { path: '/cache/bbbb', name: 'downloads/source' },
                ],
                pinCategories: PIN_CATEGORIES,
            },
        ]);
        expect(c.currentJob()).toMatchObject({ state: 'done' });
    });

    it('fails the job when a download fails, without starting it', async () => {
        const { c, jobs } = withDownloads(() => Promise.reject(new Error('sha256 mismatch')));
        expect(c.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(jobs).toEqual([]);
        expect(c.currentJob()).toMatchObject({ state: 'failed', error: 'sha256 mismatch' });
    });

    it('stops a job cancelled while its downloads are fetched, before it starts', async () => {
        let finish: (file: string) => void = () => {};
        const { c, jobs } = withDownloads(() => new Promise(resolve => (finish = resolve)));
        expect(c.startJob('g', '~/Games/g')).toBeNull();
        expect(c.startJob('g', '~/Games/g')).toMatch(/already running/);
        c.cancelJob();
        finish('/cache/bbbb');
        await settle();
        expect(jobs).toEqual([]);
        expect(c.currentJob()).toMatchObject({ state: 'cancelled' });
    });

    it('reports a job cancelled while its download fails as cancelled', async () => {
        let fail: (e: Error) => void = () => {};
        const { c } = withDownloads(() => new Promise((_resolve, reject) => (fail = reject)));
        expect(c.startJob('g', '~/Games/g')).toBeNull();
        c.cancelJob();
        fail(new Error('connection reset'));
        await settle();
        expect(c.currentJob()).toMatchObject({ state: 'cancelled' });
    });
});

describe('folderInputs', () => {
    it("takes the folder's files and its named subfolders', skipping missing ones", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        fs.mkdirSync(path.join(dir, 'mods'));
        fs.mkdirSync(path.join(dir, 'saves'));
        for (const f of ['oot.o2r', 'mods/hd.o2r', 'saves/file1.sav'])
            fs.writeFileSync(path.join(dir, f), '');
        expect(
            folderInputs(dir, declaredFiles({ subfolders: ['mods', 'gone'] })).map(f =>
                path.relative(dir, f),
            ),
        ).toEqual([path.join('mods', 'hd.o2r'), 'oot.o2r']);
    });

    /* review 2026-12-12: Lutris's default prefix is the game's own folder, and its registry
     * files hold Wine's Credential Manager */
    it.each([
        ['drive_c', ['user.reg', 'system.reg', 'userdef.reg', 'USER.REG']],
        ['dosdevices', ['user.reg', 'system.reg']],
    ])(
        'SETTINGS-41: at a prefix root (with %s) leaves out the registry, keeps the game',
        (marker, regs) => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pfx-'));
            fs.mkdirSync(path.join(dir, marker));
            for (const f of [...regs, 'game.exe', 'data.pak'])
                fs.writeFileSync(path.join(dir, f), '');
            expect(
                folderInputs(dir, declaredFiles({ subfolders: [] })).map(f => path.basename(f)),
            ).toEqual(['data.pak', 'game.exe']);
        },
    );

    /* final review 2026-12-12: a file named as a subfolder threw ENOTDIR at the route */
    it('takes no inputs from a named subfolder that is a file', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        for (const f of ['user.reg', 'game.z64']) fs.writeFileSync(path.join(dir, f), '');
        expect(
            folderInputs(dir, declaredFiles({ subfolders: ['user.reg'] })).map(f =>
                path.basename(f),
            ),
        ).toEqual(['game.z64', 'user.reg']);
    });

    it.skipIf(process.getuid?.() === 0)(
        "SETTINGS-43: says a folder can't be read since it was judged, naming it as ~/…",
        () => {
            fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
            const location = { label: 'Files', folders: ['~/Games/g'] };
            const pc = pcFolders();
            fs.chmodSync(path.join(home, 'Games', 'g'), 0o000);
            try {
                const read = readableInputs('~/Games/g', location, pc);
                /* judged again as it's read: the Steam check lists it first (FILES-21), so it's
                 * refused there, before any file is listed */
                expect(read).toBe(
                    "asks to read ~/Games/g, which can't be read: ~/Games/g (EACCES)",
                );
                expect(JSON.stringify(read)).not.toContain(os.tmpdir());
            } finally {
                fs.chmodSync(path.join(home, 'Games', 'g'), 0o755);
            }
        },
    );

    /* security audit 2026-12-12, M1: the asset code got every file in the folder, whatever
     * types the location declared */
    it('SETTINGS-52: takes only the types the location names, in subfolders too', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        fs.mkdirSync(path.join(dir, 'mods'));
        for (const f of ['game.Z64', 'notes.txt', 'mods/hack.n64', 'mods/key.pem'])
            fs.writeFileSync(path.join(dir, f), '');
        expect(
            folderInputs(
                dir,
                declaredFiles({ subfolders: ['mods'], extensions: ['.z64', '.n64'] }),
            ).map(f => path.relative(dir, f)),
        ).toEqual(['game.Z64', path.join('mods', 'hack.n64')]);
        expect(folderInputs(dir, declaredFiles({ subfolders: ['mods'] }))).toHaveLength(4);
    });

    it('SETTINGS-52: a build reads only the types its location names', () => {
        const dir = path.join(home, 'ROMs', 'n64');
        fs.mkdirSync(dir, { recursive: true });
        for (const f of ['mk64.z64', 'passwords.txt']) fs.writeFileSync(path.join(dir, f), '');
        const location = { label: 'ROM', folders: ['~/ROMs/n64'], extensions: ['.z64'] };
        const read = readableInputs('~/ROMs/n64', location, pcFolders());
        expect(typeof read === 'string' ? read : read.inputs.map(f => path.basename(f))).toEqual([
            'mk64.z64',
        ]);
    });

    it('SETTINGS-52: skips a link leading out of the folder', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-outside-'));
        fs.writeFileSync(path.join(outside, 'id_ed25519'), 'secret');
        fs.writeFileSync(path.join(dir, 'game.z64'), '');
        fs.symlinkSync(path.join(outside, 'id_ed25519'), path.join(dir, 'key.z64'));
        expect(
            folderInputs(dir, declaredFiles({ subfolders: [], extensions: ['.z64'] })).map(f =>
                path.basename(f),
            ),
        ).toEqual(['game.z64']);
    });

    it(
        `SETTINGS-52: refuses a folder of more than ${MAX_INPUT_FILES} files it takes, offering it to say why`,
        () => {
            const dir = path.join(home, 'Games', 'g');
            fs.mkdirSync(dir, { recursive: true });
            for (let i = 0; i < MAX_INPUT_FILES; i++)
                fs.writeFileSync(path.join(dir, `${i}.bin`), '');
            expect(folderInputs(dir, declaredFiles({ subfolders: [] }))).toHaveLength(
                MAX_INPUT_FILES,
            );
            fs.writeFileSync(path.join(dir, 'one-more.bin'), '');
            expect(() => folderInputs(dir, declaredFiles({ subfolders: [] }))).toThrow(
                /more than 4096/,
            );
            /* files of other types don't count */
            fs.renameSync(path.join(dir, 'one-more.bin'), path.join(dir, 'one-more.txt'));
            expect(
                folderInputs(dir, declaredFiles({ subfolders: [], extensions: ['.bin'] })),
            ).toHaveLength(MAX_INPUT_FILES);
            fs.renameSync(path.join(dir, 'one-more.txt'), path.join(dir, 'one-more.bin'));

            /* review 2026-12-13: with another folder holding inputs, the one over the limit was
             * dropped from the offer and nothing said why. Kept offered, picking it says why. */
            fs.mkdirSync(path.join(home, 'ROMs', 'g'), { recursive: true });
            fs.writeFileSync(path.join(home, 'ROMs', 'g', 'game.bin'), '');
            const location = { label: 'Files', folders: ['~/ROMs/g', '~/Games/g'] };
            expect(offeredFolders(location, pcFolders())).toEqual(['~/ROMs/g', '~/Games/g']);
            expect(readableInputs('~/Games/g', location, pcFolders())).toBe(
                '~/Games/g: holds 4097 files to build from, more than 4096',
            );
            const c = control();
            c.setFeature('demo', 'assets', true);
            expect(c.list()[0]?.games[0]?.sources.map(s => s.folder)).toContain('~/Games/g');
            expect(c.startJob('g', '~/Games/g')).toBe(
                '~/Games/g: holds 4097 files to build from, more than 4096',
            );
            expect(c.currentJob()).toBeNull();
        },
        30_000 /* not a budget: making 4,097 files on a loaded machine */,
    );

    /* 2026-12-16: 2 Ship 2 Harkinian's 4K texture pack in mods/ is 22.6 GiB on the PC, and the old
     * 4 GiB limit refused the player's whole Majora's Mask build over it */
    it("SETTINGS-52: builds from a port's folder whose texture pack is tens of GiB, when the location names its types", () => {
        const dir = path.join(home, 'Games', 'port');
        fs.mkdirSync(path.join(dir, 'mods'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'mm.o2r'), 'zip');
        /* sparse: no disk used */
        fs.writeFileSync(path.join(dir, 'mods', 'hd.o2r'), '');
        fs.truncateSync(path.join(dir, 'mods', 'hd.o2r'), 23 * 1024 ** 3);
        expect(
            folderInputs(
                dir,
                declaredFiles({ subfolders: ['mods'], extensions: ['.o2r', '.otr'] }),
            ),
        ).toEqual([path.join(dir, 'mm.o2r'), path.join(dir, 'mods', 'hd.o2r')]);
    });

    /* review of 6387e83 (2026-12-16): 64 GiB for every plugin was more than one that never said
     * which files it reads needs */
    it('SETTINGS-52: refuses a file over 4 GiB from a location that names no types, saying naming them raises it', () => {
        const dir = path.join(home, 'Games', 'port');
        fs.mkdirSync(path.join(dir, 'mods'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'mods', 'hd.o2r'), '');
        fs.truncateSync(path.join(dir, 'mods', 'hd.o2r'), MAX_INPUT_FILE_BYTES);
        expect(folderInputs(dir, declaredFiles({ subfolders: ['mods'] }))).toHaveLength(1);
        fs.truncateSync(path.join(dir, 'mods', 'hd.o2r'), MAX_INPUT_FILE_BYTES + 1);
        const read = readableInputs(
            '~/Games/port',
            { label: 'Port', folders: ['~/Games/port'], subfolders: ['mods'] },
            pcFolders(),
        );
        expect(read).toBe(
            "~/Games/port: hd.o2r is over 4 GiB, too big for a plugin that doesn't say which files it reads there (naming their types or names in its manifest raises the limit to 64 GiB)",
        );
        expect(
            readableInputs(
                '~/Games/port',
                {
                    label: 'Port',
                    folders: ['~/Games/port'],
                    subfolders: ['mods'],
                    extensions: ['.o2r'],
                },
                pcFolders(),
            ),
        ).toMatchObject({ inputs: [path.join(dir, 'mods', 'hd.o2r')] });
    });

    it('SETTINGS-52: refuses a file over the size limit, saying which on the cog', () => {
        const dir = path.join(home, 'Games', 'g');
        fs.mkdirSync(dir, { recursive: true });
        /* sparse: no disk used */
        fs.writeFileSync(path.join(dir, 'data.pak'), '');
        fs.truncateSync(path.join(dir, 'data.pak'), MAX_TYPED_INPUT_FILE_BYTES);
        expect(
            folderInputs(dir, declaredFiles({ subfolders: [], extensions: ['.pak', '.img'] })),
        ).toHaveLength(1);
        fs.writeFileSync(path.join(dir, 'disk.img'), '');
        fs.truncateSync(path.join(dir, 'disk.img'), MAX_TYPED_INPUT_FILE_BYTES + 1);
        expect(() =>
            folderInputs(dir, declaredFiles({ subfolders: [], extensions: ['.pak', '.img'] })),
        ).toThrow(/disk\.img is over 64 GiB/);
        const read = readableInputs(
            '~/Games/g',
            { label: 'Files', folders: ['~/Games/g'], extensions: ['.pak', '.img'] },
            pcFolders(),
        );
        expect(read).toBe('~/Games/g: disk.img is over 64 GiB, too big for a game file');
        /* not a type the location takes: not counted */
        expect(
            folderInputs(dir, declaredFiles({ subfolders: [], extensions: ['.pak'] })),
        ).toHaveLength(1);
    });

    /* #38, decided 2026-12-17: a game folder can hold a portable emulator's settings beside the
     * game; a plugin gets only the files it declares, never a hidden one or a link */
    it('FILES-01, FILES-03: hands over exactly the files the patterns declare', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-outside-'));
        fs.writeFileSync(path.join(outside, 'x.z64'), '');
        for (const d of ['mods/deep', 'other'])
            fs.mkdirSync(path.join(dir, d), { recursive: true });
        for (const f of [
            'game.Z64',
            'retroarch.cfg',
            '.hidden.z64',
            'mods/a.o2r',
            'mods/deep/b.o2r',
            'other/c.o2r',
        ])
            fs.writeFileSync(path.join(dir, f), '');
        fs.symlinkSync(path.join(outside, 'x.z64'), path.join(dir, 'l.z64'));
        const rel = (patterns: string[]) =>
            folderInputs(dir, patterns).map(f => path.relative(dir, f));
        expect(rel(['*.z64', 'mods/*.o2r'])).toEqual(['game.Z64', path.join('mods', 'a.o2r')]);
        expect(rel(['*'])).toEqual(['game.Z64', 'retroarch.cfg']);
        expect(rel(['mods/*.O2R'])).toEqual([path.join('mods', 'a.o2r')]);
        /* the folder is opened as written: Linux tells MODS from mods (FILES-03) */
        expect(rel(['MODS/*.o2r'])).toEqual([]);
        expect(rel(['retroarch.cfg'])).toEqual(['retroarch.cfg']);
    });

    it('FILES-03: the limits count only the files that match', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        fs.writeFileSync(path.join(dir, 'disk.iso'), '');
        fs.truncateSync(path.join(dir, 'disk.iso'), MAX_INPUT_FILE_BYTES + 1);
        fs.writeFileSync(path.join(dir, 'notes.txt'), '');
        expect(folderInputs(dir, ['*.iso'])).toEqual([path.join(dir, 'disk.iso')]);
        expect(() => folderInputs(dir, ['*'])).toThrow(/disk\.iso is over 4 GiB/);
        expect(() => folderInputs(dir, ['*.iso', 'mods/*'])).toThrow(/disk\.iso is over 4 GiB/);
    });

    it('FILES-15: a prefix root keeps its registry files from a pattern that matches them', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pfx-'));
        fs.mkdirSync(path.join(dir, 'drive_c'));
        for (const f of ['user.reg', 'game.exe']) fs.writeFileSync(path.join(dir, f), '');
        expect(folderInputs(dir, ['*.reg', 'user.reg'])).toEqual([]);
        expect(folderInputs(dir, ['*']).map(f => path.basename(f))).toEqual(['game.exe']);
    });

    it('FILES-15: a subfolder a pattern names is judged by the folder rule, as subfolders are', () => {
        fs.mkdirSync(path.join(home, '.ssh'));
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        fs.symlinkSync(path.join(home, '.ssh'), path.join(home, 'Games', 'g', 'keys'));
        const manifest = PluginManifestSchema.parse({
            id: 'p',
            name: 'P',
            version: '1.0.0',
            sdkApi: 5,
            minSdk: '0.15.0',
            code: { file: 'live.js', sha256: '0'.repeat(64) },
            assets: { file: 'assets.js', sha256: '0'.repeat(64) },
            games: [
                {
                    id: 'g',
                    title: 'G',
                    inputs: [{ label: 'G', folders: ['~/Games/g'], files: ['*.bin', 'keys/*'] }],
                },
            ],
        });
        expect(pluginFolderProblem(manifest, pcFolders())).toMatch(/SSH keys/);
        const location = manifest.games[0]?.inputs[0];
        if (!location) throw new Error('no location');
        expect(readableInputs('~/Games/g', location, pcFolders())).toMatch(/SSH keys/);
    });

    it('keeps a .reg file in a folder that is no prefix', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        fs.writeFileSync(path.join(dir, 'settings.reg'), '');
        expect(
            folderInputs(dir, declaredFiles({ subfolders: [] })).map(f => path.basename(f)),
        ).toEqual(['settings.reg']);
    });
});

describe('assetJobFor', () => {
    const assets = (pinCategories: DeclaredPinCategories) => ({
        pluginId: 'demo',
        code: 'code',
        assetCode: ASSET_CODE,
        wasm: [],
        pinCategories,
    });
    const job = (pinCategories: DeclaredPinCategories, registry = new Map<string, string>()) =>
        assetJobFor({
            coreVersion: '2.0.0',
            gameId: 'g',
            assets: assets(pinCategories),
            registry,
            from: { inputs: ['/in/a.wad'], inputRoot: '/in', pick: 'folder' },
            downloaded: [{ path: '/cache/x', name: 'downloads/x' }],
            outDir: '/out/g',
        });

    it.each<[string, DeclaredPinCategories]>([
        ["the pack's categories", PIN_CATEGORIES],
        ['a pack declaring none', []],
        ['no pack', 'no pack'],
    ])('hands the job %s', (_, declared) => {
        expect(job(declared).pinCategories).toEqual(declared);
    });

    it('names the registry manifest before the downloads', () => {
        expect(job([], new Map([['g', '/plugins/demo/registry']]))).toEqual({
            coreVersion: '2.0.0',
            pluginId: 'demo',
            gameId: 'g',
            code: 'code',
            assetCode: ASSET_CODE,
            wasm: [],
            pinCategories: [],
            inputs: ['/in/a.wad'],
            inputRoot: '/in',
            pick: 'folder',
            namedInputs: [
                {
                    path: '/plugins/demo/registry/games/g/manifest.json',
                    name: 'registry/manifest.json',
                },
                { path: '/cache/x', name: 'downloads/x' },
            ],
            outDir: '/out/g',
        });
    });
});

describe('PLUGINS-95: GET /api/plugins says where the chosen plugins stand, in one word', () => {
    const entry = (reason: string | null) => ({ permissions: [], reason, failedSha256: null });
    const withInstaller = (installer: object) =>
        control({
            install: {
                installer: {
                    info: () => null,
                    knownList: () => [],
                    damaged: null,
                    ...installer,
                } as unknown as PluginInstaller,
                routes: { routes: () => [] } as unknown as InstallRoutes,
            },
        });
    const chosenOf = (wanted: object) => withInstaller({ wanted: () => wanted }).listing().chosen;

    it('PLUGINS-95: one not tried yet, or one on its way beside a failed one, is coming', () => {
        expect(chosenOf({ demo: entry(null) })).toBe('coming');
        expect(chosenOf({ demo: entry(null), other: entry('HTTP 500') })).toBe('coming');
    });

    it('PLUGINS-95: every one failed is failed; none wanted, and a PC with no installer, are null', () => {
        expect(chosenOf({ demo: entry('HTTP 500'), other: entry('HTTP 404') })).toBe('failed');
        expect(chosenOf({})).toBeNull();
        expect(control({}).listing().chosen).toBeNull();
    });

    it('PLUGINS-95: the answer holds no id and no failure words of a wanted plugin', () => {
        const wanted = {
            'secret-id': entry('GET https://example.test/x.zip?token=SECRET123: HTTP 500'),
        };
        const text = JSON.stringify(withInstaller({ wanted: () => wanted }).listing());
        expect(text).not.toContain('SECRET123');
        expect(text).not.toContain('secret-id');
        expect(PluginsResponseSchema.parse(JSON.parse(text)).chosen).toBe('failed');
    });
});
