import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetJob, JobResult } from '../assets/job.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { withNoMaps } from '../attach/permission-migration.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { grantsFor, loaded } from '../testing/plugin-control.js';
import { PluginControl } from './control.js';
import { buildOnLaunch } from './launch-build.js';
import { BuildQuestion } from './build-question.js';
import { FileGrants } from './file-grants.js';

/* A game's maps build by themselves when it launches, once the player has agreed (MAP-80..84). */

let home = '';
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-launch-'));
    vi.stubEnv('HOME', home);
    fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
    fs.writeFileSync(path.join(home, 'Games', 'g', 'g.bin'), 'x');
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const DONE: JobResult = {
    built: 1,
    upToDate: 0,
    failed: 0,
    cancelled: false,
    undeclaredPinCategories: [],
};
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function rig(
    opts: {
        agreed?: boolean;
        result?: JobResult;
        hold?: boolean;
        inputs?: unknown[];
        second?: boolean;
        /* the games the player said Not now to */
        declined?: string[];
        refreshed?: () => void;
        /* where the player is now, for a game being read */
        live?: string;
    } = {},
) {
    const configDir = path.join(home, '.config');
    const lines: string[] = [];
    const starts: string[] = [];
    const specs: AssetJob[] = [];
    const ends: Array<() => void> = [];
    /* the places the running build was told of (MAP-332) */
    const entered: Array<string | null> = [];
    /* how often the running build was told its game quit (MAP-480) */
    const hurries: boolean[] = [];
    const world = loaded();
    const game = world.plugins[0]?.manifest.games[0];
    if (game && opts.inputs) game.inputs = opts.inputs as typeof game.inputs;
    if (game && opts.second) {
        world.plugins[0]?.manifest.games.push({ ...game, id: 'h' });
        world.assets.set('h', world.assets.get('g') as never);
    }
    let refreshes = 0;
    const buildQuestion = new BuildQuestion(configDir, () => {});
    for (const gameId of opts.declined ?? []) buildQuestion.set({ gameId, pluginId: 'demo' }, true);
    const control = new PluginControl({
        buildsWithoutDesk: true,
        loaded: world,
        buildQuestion,
        fileGrants:
            opts.agreed === false
                ? new FileGrants(configDir, () => {})
                : grantsFor(configDir, world),
        startAssetJob: (_entry, job) => {
            starts.push(job.inputRoot ?? '');
            specs.push(job);
            const result = opts.result ?? DONE;
            /* held: the worker is still running when the test looks, until `ends` lets it go */
            const done = opts.hold
                ? new Promise<JobResult>(resolve => ends.push(() => resolve(result)))
                : Promise.resolve(result);
            return {
                done,
                cancel: () => {},
                enterPlace: place => entered.push(place),
                hurry: () => void hurries.push(job.gentle === true),
            };
        },
        downloads: { fileFor: () => Promise.reject(new Error('no downloads')) },
        blocks: new ReadingBlocks(configDir, () => {}),
        reading: () => ({ records: [], activeGame: null }),
        coreVersion: '2.0.0',
        entryFile: '/not-run-by-these-tests',
        localAssetsDir: path.join(home, 'local-assets'),
        currentLocation: () => opts.live ?? null,
        onLiveSources: () => {},
        onAssetsUpdated: () => {},
        log: line => lines.push(line),
        gameFolders: () => gameFolderRoots(home, () => {}),
        refreshFolders: () => {
            refreshes++;
            opts.refreshed?.();
            return Promise.resolve();
        },
    });
    return { control, lines, starts, specs, ends, entered, hurries, refreshes: () => refreshes };
}

const build = (control: PluginControl, gameId: string) =>
    control
        .list()
        .flatMap(p => p.games)
        .find(g => g.id === gameId)?.build;

describe("the PC's answer to the build question, in GET /api/plugins (FIRSTRUN-10 to 15)", () => {
    it('FIRSTRUN-10: a game with its files has the folder a build would use, not declined, not ended', () => {
        const { control } = rig();
        expect(build(control, 'g')).toEqual({
            folder: '~/Games/g',
            missing: false,
            declined: false,
            ended: null,
        });
    });

    it('FIRSTRUN-14: a partial source is no folder to build from (an icons ROM alone is not the game)', () => {
        fs.mkdirSync(path.join(home, 'ROMs', 'g'), { recursive: true });
        fs.writeFileSync(path.join(home, 'ROMs', 'g', 'g.z64'), 'x');
        const icons = { label: 'ROM, for icons', folders: ['~/ROMs/g'], partial: true };
        const only = rig({ inputs: [icons] });
        expect(build(only.control, 'g')).toMatchObject({ folder: null, missing: false });
        const both = rig({ inputs: [icons, { label: 'Steam copy', folders: ['~/Games/g'] }] });
        expect(build(both.control, 'g')?.folder).toBe('~/Games/g');
    });

    describe('MAP-652: a folder that builds some of the maps', () => {
        const wads = (folders: string[], more: object = {}) => ({
            label: folders.join(),
            folders,
            files: ['*.wad', 'names.kpf'],
            ...more,
        });
        const own = wads(['~/Games/g/wads'], { partial: true });
        const steam = wads(['~/Games/g-steam']);
        const put = (folder: string, file: string) => {
            fs.mkdirSync(path.join(home, 'Games', folder), { recursive: true });
            fs.writeFileSync(path.join(home, 'Games', folder, file), 'x');
        };

        it('is built from when no folder builds them all and it takes the same kind of files', async () => {
            put('g/wads', 'free.wad');
            const { control } = rig({ inputs: [own, steam], hold: true });
            expect(build(control, 'g')).toMatchObject({ folder: '~/Games/g/wads', missing: false });
            await buildOnLaunch(control, 'g');
            await settle();
            expect(control.currentJob()?.folder).toBe('~/Games/g/wads');
        });

        it('waits behind a folder that builds them all, whichever is listed first, and only while that one holds files', () => {
            put('g/wads', 'free.wad');
            fs.mkdirSync(path.join(home, 'Games', 'g-steam'));
            const inputs = [own, steam];
            expect(build(rig({ inputs }).control, 'g')?.folder).toBe('~/Games/g/wads');
            put('g-steam', 'whole.wad');
            expect(build(rig({ inputs }).control, 'g')?.folder).toBe('~/Games/g-steam');
        });

        it('is no folder to build from while it holds none of the files, or is switched off', () => {
            fs.mkdirSync(path.join(home, 'Games', 'g', 'wads'), { recursive: true });
            const { control } = rig({ inputs: [own, steam] });
            expect(build(control, 'g')?.folder).toBeNull();
            put('g/wads', 'free.wad');
            const { control: off } = rig({ inputs: [own, steam] });
            expect(build(off, 'g')?.folder).toBe('~/Games/g/wads');
            expect(off.opts.blocks.setFolder('~/Games/g/wads', true, true)).toBeNull();
            expect(build(off, 'g')?.folder).toBeNull();
        });

        it.each([
            ['other files than the whole one', { files: ['*.z64'] }],
            ['one file more than the whole one', { files: ['*.wad', '*.z64'] }],
            ['no files by name', { files: undefined }],
        ])('is never built from when it takes %s', (_what, more) => {
            put('g/wads', 'free.wad');
            put('g/wads', 'g.z64');
            const other = { ...own, ...more };
            expect(build(rig({ inputs: [other, steam] }).control, 'g')?.folder).toBeNull();
        });
    });

    it('FIRSTRUN-15: a folder that holds none of the files is no folder, and is not "not found" either; no folder at all is', () => {
        fs.rmSync(path.join(home, 'Games', 'g', 'g.bin'));
        const empty = rig({ inputs: [{ label: 'Steam copy', folders: ['~/Games/g'] }] });
        expect(build(empty.control, 'g')).toMatchObject({ folder: null });
        fs.rmSync(path.join(home, 'Games'), { recursive: true });
        const none = rig({ inputs: [{ label: 'Steam copy', folders: ['~/Games/g'] }] });
        expect(build(none.control, 'g')).toMatchObject({ folder: null, missing: true });
    });

    it('FIRSTRUN-12: the PC says which games the player said Not now to, by game', () => {
        const { control } = rig({ second: true, declined: ['g'] });
        expect(build(control, 'g')?.declined).toBe(true);
        expect(build(control, 'h')?.declined).toBe(false);
    });

    it('FIRSTRUN-10, MAP-81: a cancelled or failed last run is told, and stays told after a restart', async () => {
        const first = rig({ result: { ...DONE, built: 0, cancelled: true } });
        expect(first.control.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(build(first.control, 'g')?.ended).toBe('cancelled');
        const again = rig();
        expect(build(again.control, 'g')?.ended).toBe('cancelled');
        const failed = rig({ result: { ...DONE, built: 0, failed: 1 } });
        fs.rmSync(path.join(home, 'local-assets'), { recursive: true, force: true });
        expect(failed.control.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(build(failed.control, 'g')?.ended).toBe('failed');
    });

    it('FIRSTRUN-12, 14: a Not now to one game does not stop the plugin’s other game being built by itself, and the game said no to is not built', async () => {
        const { control, starts } = rig({ second: true, declined: ['g'] });
        await buildOnLaunch(control, 'g');
        await settle();
        expect(starts).toEqual([]);
        await buildOnLaunch(control, 'h');
        await settle();
        expect(control.currentJob()?.gameId).toBe('h');
    });

    it('SETTINGS-670: a game held from building maps has no folder to build from, whatever appears; the plugin’s other game keeps its folder', () => {
        const { control } = rig({ second: true });
        const perms = control.opts.blocks.permissions.now();
        if (perms.kind !== 'ok') throw new Error('expected ok');
        expect(
            control.opts.blocks.permissions.write(withNoMaps(perms.content, 'g', true)),
        ).toBeNull();
        expect(build(control, 'g')).toMatchObject({ folder: null });
        expect(build(control, 'h')?.folder).toBe('~/Games/g');
    });

    it('SETTINGS-672: the plugin’s maps read as off once the game holding its only folder is held, and on without the hold', () => {
        const { control } = rig();
        const assetsOn = () => control.list()[0]?.features.assets.on;
        expect(assetsOn()).toBe(true);
        const perms = control.opts.blocks.permissions.now();
        if (perms.kind !== 'ok') throw new Error('expected ok');
        expect(
            control.opts.blocks.permissions.write(withNoMaps(perms.content, 'g', true)),
        ).toBeNull();
        expect(assetsOn()).toBe(false);
    });
});
