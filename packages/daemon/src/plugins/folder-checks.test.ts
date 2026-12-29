import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { FolderChecks, type FolderChecksAt } from '../game-folders/folder-checks.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { grantsFor, loaded } from '../testing/plugin-control.js';
import { PluginControl } from './control.js';
import { gameIsBlocked, permissionListing } from './permission-host.js';

/* A busy PC is not asked to look at every game's folders for every request of the list
 * (docs/specs/settings.md, SETTINGS-642 to 644): the checks are kept a short while, and what a
 * player answered is never part of what is kept. */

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
const foundIn = (places: ReturnType<FolderChecksAt['places']>) =>
    places.filter(p => p.here === true).map(p => p.folder);

/* every look at the disk the folder rule makes: the host's and the checks' own */
function diskLooks(under?: string) {
    const spies = (['readdirSync', 'statSync', 'lstatSync', 'readlinkSync'] as const).map(name =>
        vi.spyOn(fs, name),
    );
    const mine = (call: unknown[]) => under === undefined || String(call[0]).includes(under);
    return () => spies.reduce((sum, spy) => sum + spy.mock.calls.filter(mine).length, 0);
}

/* `'daemon'`: the control makes its own, with the daemon's own clock */
function rig(
    checks: FolderChecks | 'daemon' = new FolderChecks(() => now),
    problem: string | null = null,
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
        gameFolders: () => ({
            ...gameFolderRoots(home, () => {}, undefined, running),
            buildFoldersProblem: problem,
        }),
        refreshFolders: () => Promise.resolve(),
        ...(checks === 'daemon' ? {} : { folderChecks: checks }),
    });
    return { control, running, world };
}

const gameOf = (control: PluginControl) => {
    const game = control.listing(true).plugins[0]?.games[0];
    if (!game) throw new Error('no game listed');
    return game;
};

describe('SETTINGS-642: the folder checks are not redone for every request', () => {
    it('SETTINGS-642: 50 requests of the list look at the disk no more than one', () => {
        const { control } = rig();
        const looks = diskLooks();
        control.listing(true);
        const one = looks();
        expect(one).toBeGreaterThan(0);
        for (let i = 0; i < 49; i += 1) control.listing(true);
        expect(looks()).toBe(one);
    });

    it("SETTINGS-642: forgetting the PC's folders keeps what was kept for a game; invalidating keeps nothing", () => {
        const { running, world } = rig();
        const game = world.plugins[0]?.manifest.games[0];
        if (!game) throw new Error('no game');
        const checks = new FolderChecks(() => now);
        const make = () => gameFolderRoots(home, () => {}, undefined, running);
        const pc = checks.pc(make);
        const owner = { pluginId: 'p', paired: true };
        const kept = checks.at(pc).of(game, owner);
        checks.forgetRoots();
        expect(checks.pc(make)).not.toBe(pc);
        expect(checks.at(pc).of(game, owner)).toBe(kept);
        checks.invalidate();
        expect(checks.at(pc).of(game, owner)).not.toBe(kept);
    });

    it('SETTINGS-642: the answer is the same whether it was looked up or kept', () => {
        const { control } = rig();
        const first = JSON.stringify(control.listing(true));
        expect(JSON.stringify(control.listing(true))).toBe(first);
    });

    it('SETTINGS-642: after the lifetime they are looked at again', () => {
        const { control } = rig();
        const looks = diskLooks();
        control.listing(true);
        const one = looks();
        now += 1999;
        control.listing(true);
        expect(looks()).toBe(one);
        now += 2;
        control.listing(true);
        expect(looks()).toBe(one * 2);
    });

    it('SETTINGS-642: with the daemon’s own clock, and nothing passed in, requests close together share one look', () => {
        const clock = vi.spyOn(performance, 'now').mockReturnValue(10_000);
        const { control } = rig('daemon');
        const looks = diskLooks();
        control.listing(true);
        const one = looks();
        control.listing(true);
        expect(looks()).toBe(one);
        clock.mockReturnValue(10_000 + 60_000);
        control.listing(true);
        expect(looks()).toBe(one * 2);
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

describe('SETTINGS-655: a look that takes long is kept from when it ended, and made once a request', () => {
    /* every directory read of the disk takes 900 ms of the checks' clock */
    function slowDisk() {
        const real = fs.readdirSync.bind(fs) as (...a: unknown[]) => unknown;
        vi.spyOn(fs, 'readdirSync').mockImplementation(((...args: unknown[]) => {
            now += 900;
            return real(...args);
        }) as typeof fs.readdirSync);
    }

    it('SETTINGS-655: a look slower than the lifetime is still reused by the request right after it', () => {
        const { running, world } = rig();
        const game = world.plugins[0]?.manifest.games[0];
        if (!game) throw new Error('no game');
        slowDisk();
        const pc = gameFolderRoots(home, () => {}, undefined, running);
        const checks = new FolderChecks(() => now);
        const owner = { pluginId: 'p', paired: true };
        const first = checks.at(pc).of(game, owner);
        expect(now).toBeGreaterThan(2000);
        expect(checks.at(pc).of(game, owner)).toBe(first);
    });

    it('SETTINGS-655: one request looks at a game once, however many times its list asks', () => {
        const { running, world } = rig();
        const game = world.plugins[0]?.manifest.games[0];
        if (!game) throw new Error('no game');
        slowDisk();
        const pc = gameFolderRoots(home, () => {}, undefined, running);
        /* a lifetime shorter than one look: only the request's own memory can stop a second look */
        const checks = new FolderChecks(() => (now += 5), 1);
        const owner = { pluginId: 'p', paired: true };
        const looks = diskLooks();
        const request = checks.at(pc);
        request.of(game, owner);
        const one = looks();
        expect(one).toBeGreaterThan(0);
        request.of(game, owner);
        request.of(game, owner);
        expect(looks()).toBe(one);
    });

    it('SETTINGS-655: a game whose maps are not built is asked for its existing folders alone, not looked at in full', () => {
        const { running, world } = rig();
        const game = world.plugins[0]?.manifest.games[0];
        if (!game) throw new Error('no game');
        const pc = gameFolderRoots(home, () => {}, undefined, running);
        const owner = { pluginId: 'p', paired: true };
        const full = diskLooks();
        new FolderChecks(() => now).at(pc).of(game, owner);
        const everything = full();
        vi.restoreAllMocks();
        const looks = diskLooks();
        const places = new FolderChecks(() => now).at(pc).places(game, owner);
        expect(foundIn(places)).toEqual(['~/Games/g']);
        expect(looks()).toBeLessThan(everything);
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
    it('SETTINGS-643: a folder the player agreed to is listed at once', () => {
        const { control } = rig();
        expect(gameOf(control).sources.map(s => s.folder)).toEqual(['~/Games/g']);
        const elsewhere = path.join(home, 'Apps', 'copy');
        fs.mkdirSync(elsewhere, { recursive: true });
        fs.writeFileSync(path.join(elsewhere, 'g.bin'), 'x');
        agreeTo(elsewhere);
        expect(gameOf(control).sources.map(s => s.folder)).toHaveLength(2);
    });

    it('SETTINGS-643: a folder the player forgot is gone at once', () => {
        const elsewhere = path.join(home, 'Apps', 'copy');
        fs.mkdirSync(elsewhere, { recursive: true });
        fs.writeFileSync(path.join(elsewhere, 'g.bin'), 'x');
        agreeTo(elsewhere);
        const { control, running } = rig();
        expect(gameOf(control).sources).toHaveLength(2);
        running.forgetGame('g');
        expect(gameOf(control).sources.map(s => s.folder)).toEqual(['~/Games/g']);
    });

    it('SETTINGS-643: plugins loaded again are looked at again by the next request, not kept from before', () => {
        const { control, world } = rig();
        control.listing(true);
        control.setLoaded(world);
        const looks = diskLooks();
        control.listing(true);
        expect(looks()).toBeGreaterThan(0);
    });
});

describe('SETTINGS-644: blocks are never part of what is kept', () => {
    it('SETTINGS-644: a game blocked or allowed shows in the next request, with no new look at the disk', () => {
        const { control } = rig();
        expect(gameOf(control).blocked).toBe(false);
        expect(control.setGameBlocked('g', true)).toBeNull();
        const looks = diskLooks();
        expect(gameOf(control).blocked).toBe(true);
        expect(looks()).toBe(0);
        expect(control.setGameBlocked('g', false)).toBeNull();
        expect(gameOf(control).blocked).toBe(false);
    });

    it('SETTINGS-644: a folder blocked is never the one a build would use, whatever was kept before', () => {
        const { control: held } = rig();
        expect(gameOf(held).build?.folder).toBe('~/Games/g');
        expect(held.setFolderBlocked('~/Games/g', true)).toBeNull();
        const looks = diskLooks();
        const blocked = gameOf(held);
        expect(looks()).toBe(0);
        expect(blocked.sources.map(s => [s.folder, s.blocked])).toEqual([['~/Games/g', true]]);
        expect(blocked.build?.folder).toBeNull();
        expect(held.setFolderBlocked('~/Games/g', false)).toBeNull();
        expect(gameOf(held).build?.folder).toBe('~/Games/g');
    });

    it('SETTINGS-644: while a game is blocked, no folder of its is built from, kept or not', () => {
        const { control } = rig();
        gameOf(control);
        expect(control.setGameBlocked('g', true)).toBeNull();
        const game = gameOf(control);
        expect(game.blocked).toBe(true);
        expect(control.startJob('g', '~/Games/g')).not.toBeNull();
    });
});

describe('SETTINGS-679: what is kept is never older than the lifetime in any part', () => {
    it("SETTINGS-679: a check made from the PC's folders late in their life expires when they do", () => {
        const { running, world } = rig();
        const game = world.plugins[0]?.manifest.games[0];
        if (!game) throw new Error('no game');
        const checks = new FolderChecks(() => now);
        const make = () => gameFolderRoots(home, () => {}, undefined, running);
        const owner = { pluginId: 'p', paired: true };
        const looks = diskLooks();
        const pc = checks.pc(make);
        now = 1500;
        const first = checks.at(pc).of(game, owner);
        const one = looks();
        /* the folders are 2.1 s old and the check 0.6 s: the check is older than the disk's word */
        now = 2100;
        const second = checks.at(checks.pc(make)).of(game, owner);
        expect(second).not.toBe(first);
        expect(looks()).toBeGreaterThan(one);
        /* one made from the new folders is kept as before */
        now = 2200;
        expect(checks.at(checks.pc(make)).of(game, owner)).toBe(second);
    });

    function setUp() {
        const { running, world } = rig();
        const game = world.plugins[0]?.manifest.games[0];
        if (!game) throw new Error('no game');
        const checks = new FolderChecks(() => now);
        const make = () => gameFolderRoots(home, () => {}, undefined, running);
        return { game, checks, make, owner: { pluginId: 'p', paired: true } };
    }

    it('SETTINGS-679: a check taken through young folders is reused; through old folders it is not', () => {
        const { game, checks, make, owner } = setUp();
        const pc = checks.pc(make);
        now = 1500;
        const first = checks.at(pc).of(game, owner);
        /* the check is 0.4 s old and the folders 1.9 s: both young */
        now = 1900;
        expect(checks.at(pc).of(game, owner)).toBe(first);
        /* the check is 0.6 s old, the folders it was made through 2.1 s: only they are old */
        now = 2100;
        expect(checks.at(pc).of(game, owner)).not.toBe(first);
    });

    it('SETTINGS-679: the existing folders of a kept check are given while it is young in every part, and looked at again when its folders are old', () => {
        const { game, checks, make, owner } = setUp();
        const pc = checks.pc(make);
        now = 1500;
        checks.at(pc).of(game, owner);
        const looks = diskLooks();
        now = 1900;
        expect(foundIn(checks.at(pc).places(game, owner))).toEqual(['~/Games/g']);
        expect(looks()).toBe(0);
        now = 2100;
        expect(foundIn(checks.at(pc).places(game, owner))).toEqual(['~/Games/g']);
        expect(looks()).toBeGreaterThan(0);
    });

    it('SETTINGS-679: folders not made by the checks have no age of their own: only the check is judged', () => {
        const { game, checks, make, owner } = setUp();
        const unmade = make();
        const first = checks.at(unmade).of(game, owner);
        now = 1999;
        expect(checks.at(unmade).of(game, owner)).toBe(first);
        now = 2000;
        expect(checks.at(unmade).of(game, owner)).not.toBe(first);
    });
});
