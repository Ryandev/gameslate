import { builderCount } from '../assets/builder-worker.js';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readMapsBuilt, recordRun, recordStarted } from '../assets/build-record.js';
import { guardNotNull } from '@gameslate/sdk';
import type { AssetJob, JobResult } from '../assets/job.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { ASSET_CODE, grantsFor, loaded } from '../testing/plugin-control.js';
import { PluginControl } from './control.js';
import { mapsDeleteDepsOf } from '../http/maps-delete-routes.js';
import { deleteMaps } from './delete-maps.js';
import { buildOnLaunch } from './launch-build.js';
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
/* A read-only folder stays writable for root, and on Windows chmod does nothing: the MAP-105 test
 * then has no failed write to see, so it is left out there (it runs wherever chmod 0555 holds). */
const readOnlyHolds = (() => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-readonly-'));
    try {
        fs.chmodSync(dir, 0o555);
        fs.accessSync(dir, fs.constants.W_OK);
        return false;
    } catch {
        /* Recovered: not writable is the answer asked for */
        return true;
    } finally {
        fs.chmodSync(dir, 0o755);
        fs.rmSync(dir, { recursive: true, force: true });
    }
})();
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function rig(
    opts: {
        agreed?: boolean;
        result?: JobResult;
        hold?: boolean;
        inputs?: unknown[];
        second?: boolean;
        refreshed?: () => void;
        /* where the player is now, for a game being read */
        live?: string;
        /* a folder outside the manifest's that the player agreed to for the game */
        agreedFolder?: string;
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
    if (opts.agreedFolder !== undefined) {
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(
            path.join(configDir, 'game-folders.json'),
            JSON.stringify({
                agreed: { 'demo/g': [opts.agreedFolder] },
                declined: {},
                /* agreed for the one pattern the agreed-folder tests declare (GAMEDIR-45) */
                files: { 'demo/g': { [opts.agreedFolder]: ['*.bin'] } },
            }),
        );
    }
    const running = new RunningFolders(
        configDir,
        () => {},
        () => ({ exePath: () => '/nowhere/none', environment: () => '' }),
    );
    let refreshes = 0;
    const control = new PluginControl({
        buildsWithoutDesk: true,
        loaded: world,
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
        gameFolders: () => gameFolderRoots(home, () => {}, undefined, running),
        refreshFolders: () => {
            refreshes++;
            opts.refreshed?.();
            return Promise.resolve();
        },
    });
    return {
        control,
        running,
        lines,
        starts,
        specs,
        ends,
        entered,
        hurries,
        refreshes: () => refreshes,
    };
}

describe('building a game by itself when it launches', () => {
    it('MAP-80: starts at once from the first offered folder, with the job in place before its worker', async () => {
        const { control, starts } = rig({ hold: true });
        await buildOnLaunch(control, 'g');
        await settle();
        expect(control.currentJob()).toMatchObject({
            gameId: 'g',
            folder: '~/Games/g',
            state: 'running',
            total: 0,
        });
        await settle();
        expect(starts).toHaveLength(1);
    });

    it('MAP-80: a game whose maps are built is left alone', async () => {
        const { control } = rig();
        const out = path.join(home, 'local-assets', 'g');
        fs.mkdirSync(out, { recursive: true });
        recordRun(out, { outcome: 'done', built: 1, replacedAll: true }, ASSET_CODE, new Date(0));
        await buildOnLaunch(control, 'g');
        expect(control.currentJob()).toBeNull();
    });

    it('MAP-80: a game no plugin builds, or one running another job, starts nothing', async () => {
        const { control } = rig();
        await buildOnLaunch(control, 'nobody');
        expect(control.currentJob()).toBeNull();
        expect(control.startJob('g', '~/Games/g')).toBeNull();
        const first = control.currentJob()?.id;
        await buildOnLaunch(control, 'g');
        expect(control.currentJob()?.id).toBe(first);
    });

    it('MAP-82: until the player has agreed to the files nothing starts, and nothing is logged', async () => {
        const { control, lines, starts } = rig({ agreed: false });
        await buildOnLaunch(control, 'g');
        await settle();
        expect(control.currentJob()).toBeNull();
        expect(starts).toEqual([]);
        expect(lines.filter(l => !l.startsWith('[permissions]'))).toEqual([]);
    });

    it('MAP-82: once the files are allowed the next sight of the game builds', async () => {
        const { control } = rig({ agreed: false, hold: true });
        await buildOnLaunch(control, 'g');
        const grants = control.list()[0]?.files.grants ?? [];
        expect(control.acceptFiles('demo', grants)).toBeNull();
        await buildOnLaunch(control, 'g');
        await settle();
        expect(control.currentJob()?.state).toBe('running');
    });

    it('MAP-83: map building off starts nothing', async () => {
        const { control, lines } = rig();
        control.setFeature('demo', 'assets', false);
        await buildOnLaunch(control, 'g');
        expect(control.currentJob()).toBeNull();
        /* the old maps switch off stands as a hold (SETTINGS-286): nothing is started, and the
         * launch says nothing, as it does for any held plugin */
        expect(lines.filter(l => !l.startsWith('[permissions]'))).toEqual([]);
    });

    it('MAP-83: a blocked game or a blocked folder starts nothing', async () => {
        const blockedGame = rig();
        blockedGame.control.setGameBlocked('g', true);
        await buildOnLaunch(blockedGame.control, 'g');
        expect(blockedGame.control.currentJob()).toBeNull();
    });

    it('MAP-83: a block made while the folders are looked up stops the start, and a start of the cog is refused', async () => {
        const holder: { rig?: ReturnType<typeof rig> } = {};
        holder.rig = rig({ refreshed: () => holder.rig?.control.setGameBlocked('g', true) });
        await buildOnLaunch(holder.rig.control, 'g');
        expect(holder.rig.control.currentJob()).toBeNull();
        expect(holder.rig.starts).toEqual([]);
        /* stopped by its own check, not refused by the start: nothing is logged */
        expect(holder.rig.lines.filter(l => !l.startsWith('[permissions]'))).toEqual([]);
        expect(holder.rig.control.startJob('g', '~/Games/g')).toMatch(/blocked/);
    });

    it('MAP-83: a blocked folder is skipped for the next offered one, and all blocked starts nothing', async () => {
        fs.mkdirSync(path.join(home, 'ROMs', 'g'), { recursive: true });
        const one = rig();
        one.control.setFolderBlocked('~/ROMs/g', true);
        await buildOnLaunch(one.control, 'g');
        expect(one.control.currentJob()?.folder).toBe('~/Games/g');
        const all = rig();
        all.control.setFolderBlocked('~/ROMs/g', true);
        all.control.setFolderBlocked('~/Games/g', true);
        await buildOnLaunch(all.control, 'g');
        expect(all.control.currentJob()).toBeNull();
        /* the last folder off also stands as the hold (SETTINGS-599): nothing is built, and said so */
        expect(all.control.mapsHeld('demo')).toBe(true);
    });

    describe('GAMEDIR-08: a folder the player agreed to', () => {
        let dir = '';
        beforeEach(() => {
            dir = path.join(fs.realpathSync(home), 'Apps', 'game');
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, 'g.bin'), 'x');
            /* only the agreed folder has the game */
            fs.rmSync(path.join(home, 'Games', 'g', 'g.bin'));
        });
        const inputs = (partial = false) => [
            {
                label: 'Copy',
                folders: ['~/Games/g'],
                files: ['*.bin'],
                ...(partial && { partial }),
            },
        ];

        it('is built from when the game starts', async () => {
            const { control, running, starts, lines } = rig({
                agreedFolder: dir,
                inputs: inputs(),
            });
            await buildOnLaunch(control, 'g');
            await settle();
            expect(lines.filter(l => !l.startsWith('[permissions]'))).toEqual([]);
            expect(starts).toEqual([dir]);
            expect(control.currentJob()?.folder).toBe(running.aliasOf(dir));
        });

        it('is not built from while it is blocked, once its files are gone, or when it is for some of the maps', async () => {
            const partial = rig({ agreedFolder: dir, inputs: inputs(true) });
            await buildOnLaunch(partial.control, 'g');
            /* the block is saved on this PC, and the last folder off holds the plugin's maps
             * (SETTINGS-599): the folder is blocked last, so it doesn't answer for the others */
            const blocked = rig({ agreedFolder: dir, inputs: inputs() });
            blocked.control.setFolderBlocked(blocked.running.aliasOf(dir), true);
            await buildOnLaunch(blocked.control, 'g');
            blocked.control.setFolderBlocked(blocked.running.aliasOf(dir), false);
            fs.rmSync(path.join(dir, 'g.bin'));
            const gone = rig({ agreedFolder: dir, inputs: inputs() });
            await buildOnLaunch(gone.control, 'g');
            await settle();
            for (const r of [blocked, partial, gone]) expect(r.starts).toEqual([]);
            for (const r of [partial, gone])
                expect(r.lines.join('\n')).toMatch(/no folder to build from/);
        });
    });

    it('MAP-81: a build that failed is not started again when the game is seen again', async () => {
        const { control, starts } = rig({ result: { ...DONE, built: 0, failed: 1 } });
        await buildOnLaunch(control, 'g');
        await settle();
        expect(control.currentJob()?.state).toBe('failed');
        await buildOnLaunch(control, 'g');
        await settle();
        expect(starts).toHaveLength(1);
    });

    it('MAP-81: a refusal is logged and tried again the next time the game is seen', async () => {
        const { control, lines } = rig({ hold: true });
        fs.rmSync(path.join(home, 'Games', 'g'), { recursive: true });
        await buildOnLaunch(control, 'g');
        expect(lines.join('\n')).toMatch(/not building g on launch/);
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        fs.writeFileSync(path.join(home, 'Games', 'g', 'g.bin'), 'x');
        await buildOnLaunch(control, 'g');
        await settle();
        expect(control.currentJob()?.state).toBe('running');
    });

    it('MAP-81: one reason is logged once, not for each time the game is seen', async () => {
        const { control, lines } = rig({ hold: true });
        fs.rmSync(path.join(home, 'Games', 'g'), { recursive: true });
        for (let i = 0; i < 5; i++) await buildOnLaunch(control, 'g');
        expect(lines.filter(l => /no folder to build from/.test(l))).toHaveLength(1);
    });

    it('MAP-81: a build the player cancelled is not started again by itself, nor after a restart', async () => {
        const first = rig({ result: { ...DONE, built: 0, cancelled: true } });
        expect(first.control.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(first.control.currentJob()?.state).toBe('cancelled');
        /* a new run of GameSlate: a new control over the same disk */
        const again = rig();
        await buildOnLaunch(again.control, 'g');
        await settle();
        expect(again.starts).toEqual([]);
    });

    it('MAP-81: a build that failed is not started again after a restart, while a new asset code is', async () => {
        const first = rig({ result: { ...DONE, built: 0, failed: 1 } });
        await buildOnLaunch(first.control, 'g');
        await settle();
        const again = rig();
        await buildOnLaunch(again.control, 'g');
        await settle();
        expect(again.starts).toEqual([]);
        /* the plugin's asset code is another one now than the one that failed */
        const out = path.join(home, 'local-assets', 'g');
        const earlier = { ...ASSET_CODE, sha256: 'b'.repeat(64) };
        recordRun(out, { outcome: 'failed', built: 0, replacedAll: false }, earlier, new Date(0));
        await buildOnLaunch(again.control, 'g');
        await settle();
        expect(again.starts).toHaveLength(1);
    });

    it('MAP-85: a build cut short, which left maps and a begun record, is built again', async () => {
        const out = path.join(home, 'local-assets', 'g');
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, 'manifest.json'), '{}');
        recordStarted(out, ASSET_CODE, new Date(0));
        expect(readMapsBuilt(out, ASSET_CODE).state).toBe('none');
        const { control } = rig({ hold: true });
        await buildOnLaunch(control, 'g');
        await settle();
        expect(control.currentJob()?.state).toBe('running');
    });

    it('MAP-106: a begun record of another process still running is a run in progress, not one cut short', async () => {
        const out = path.join(home, 'local-assets', 'g');
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, 'manifest.json'), '{}');
        /* this test's parent is alive and is not this process; begun after this boot */
        recordStarted(out, ASSET_CODE, new Date(), process.ppid);
        const { control, starts, lines } = rig();
        await buildOnLaunch(control, 'g');
        await settle();
        expect(control.currentJob()).toBeNull();
        expect(starts).toEqual([]);
        /* held back by a number that may be another program's now: the log says so, once */
        await buildOnLaunch(control, 'g');
        await settle();
        expect(
            lines.filter(l => /not building g on launch: a process that began/.test(l)),
        ).toHaveLength(1);
    });

    it('MAP-106: a process the system will not answer for starts nothing, and the log says so once', async () => {
        const out = path.join(home, 'local-assets', 'g');
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, 'manifest.json'), '{}');
        recordStarted(out, ASSET_CODE, new Date(), 4242);
        const kill = vi.spyOn(process, 'kill').mockImplementation(() => {
            throw Object.assign(new Error('EINVAL'), { code: 'EINVAL' });
        });
        try {
            const { control, starts, lines } = rig();
            for (let i = 0; i < 3; i++) {
                await buildOnLaunch(control, 'g');
                await settle();
            }
            expect(kill).toHaveBeenCalledWith(4242, 0);
            expect(starts).toEqual([]);
            expect(control.currentJob()).toBeNull();
            expect(
                lines.filter(l =>
                    /\[maps\] building g on launch failed: .*could not tell whether process 4242 is running/.test(
                        l,
                    ),
                ),
            ).toHaveLength(1);
        } finally {
            kill.mockRestore();
        }
    });

    it('MAP-106: a begun record from before this boot is a run cut short, whatever its pid answers', async () => {
        const out = path.join(home, 'local-assets', 'g');
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, 'manifest.json'), '{}');
        /* a live pid (this test's parent) written before the PC last started: another program's now */
        recordStarted(out, ASSET_CODE, new Date(0), process.ppid);
        const { control, starts } = rig();
        await buildOnLaunch(control, 'g');
        await settle();
        expect(starts).toHaveLength(1);
    });

    it('MAP-106: a failure said once is said again after a try that ended without it', async () => {
        const out = path.join(home, 'local-assets', 'g');
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, 'manifest.json'), '{}');
        recordStarted(out, ASSET_CODE, new Date(), 4242);
        let answer: 'EINVAL' | 'alive' = 'EINVAL';
        const kill = vi.spyOn(process, 'kill').mockImplementation(() => {
            if (answer === 'alive') return true;
            throw Object.assign(new Error('EINVAL'), { code: 'EINVAL' });
        });
        try {
            const { control, starts, lines } = rig();
            const failures = () => lines.filter(l => /building g on launch failed/.test(l)).length;
            await buildOnLaunch(control, 'g');
            await settle();
            expect(failures()).toBe(1);
            /* the pid answers: a try with no failure, held back (said, not failed) */
            answer = 'alive';
            await buildOnLaunch(control, 'g');
            await settle();
            expect(failures()).toBe(1);
            answer = 'EINVAL';
            await buildOnLaunch(control, 'g');
            await settle();
            expect(failures()).toBe(2);
            expect(starts).toEqual([]);
            expect(kill).toHaveBeenCalled();
        } finally {
            kill.mockRestore();
        }
    });

    it('MAP-106: a begun record of a process that is gone is a run cut short, built again', async () => {
        const out = path.join(home, 'local-assets', 'g');
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, 'manifest.json'), '{}');
        const child = spawnSync(process.execPath, ['-e', '']);
        guardNotNull(child.pid, 'the child had no pid');
        recordStarted(out, ASSET_CODE, new Date(0), child.pid);
        const { control, starts } = rig();
        await buildOnLaunch(control, 'g');
        await settle();
        expect(starts).toHaveLength(1);
    });

    it.runIf(readOnlyHolds)(
        'MAP-105: an end that could not be written down is still not built again by itself',
        async () => {
            const out = path.join(home, 'local-assets', 'g');
            fs.mkdirSync(out, { recursive: true });
            fs.chmodSync(out, 0o555);
            try {
                const { control, starts, lines } = rig({
                    result: { ...DONE, built: 0, failed: 1 },
                });
                await buildOnLaunch(control, 'g');
                await settle();
                expect(control.currentJob()?.state).toBe('failed');
                expect(lines.join('\n')).toMatch(/could not keep how g's build ended/);
                for (let i = 0; i < 3; i++) await buildOnLaunch(control, 'g');
                await settle();
                expect(starts).toHaveLength(1);
            } finally {
                fs.chmodSync(out, 0o755);
            }
        },
    );

    it('MAP-85: maps from before records were kept are still left alone', async () => {
        const out = path.join(home, 'local-assets', 'g');
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, 'manifest.json'), '{}');
        const { control } = rig();
        await buildOnLaunch(control, 'g');
        expect(control.currentJob()).toBeNull();
    });

    it('MAP-86: a build the PC starts uses one builder thread, and says so to its worker', async () => {
        const { control, specs } = rig({ hold: true });
        await buildOnLaunch(control, 'g');
        await settle();
        expect(specs[0]?.gentle).toBe(true);
    });

    it("MAP-86: the cog's build is gentle only while the game is being read", async () => {
        const live = rig({ live: 'somewhere' });
        expect(live.control.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(live.specs[0]?.gentle).toBe(true);
        const idle = rig();
        expect(idle.control.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        expect(idle.specs[0]?.gentle).toBeUndefined();
    });

    it('MAP-87: a second game seen while one builds waits, with no look at folders or lines in the log, and starts when the first ends', async () => {
        const { control, lines, ends, refreshes } = rig({ hold: true, second: true });
        await buildOnLaunch(control, 'g');
        await settle();
        const before = refreshes();
        for (let i = 0; i < 6; i++) {
            await buildOnLaunch(control, 'h');
            await buildOnLaunch(control, 'g');
        }
        expect(refreshes()).toBe(before);
        expect(lines.filter(l => !l.startsWith('[permissions]'))).toEqual([]);
        expect(control.currentJob()?.gameId).toBe('g');
        ends[0]?.();
        await settle();
        await settle();
        expect(control.currentJob()).toMatchObject({ gameId: 'h', state: 'running' });
    });

    it('MAP-88: a partial source is never the one built from, and a folder without the files is skipped', async () => {
        fs.mkdirSync(path.join(home, 'ROMs', 'g'), { recursive: true });
        fs.writeFileSync(path.join(home, 'ROMs', 'g', 'g.z64'), 'x');
        const icons = { label: 'ROM, for icons', folders: ['~/ROMs/g'], partial: true };
        const mixed = rig({
            hold: true,
            inputs: [icons, { label: 'Steam copy', folders: ['~/Games/g'] }],
        });
        await buildOnLaunch(mixed.control, 'g');
        await settle();
        expect(mixed.control.currentJob()?.folder).toBe('~/Games/g');
        const only = rig({ inputs: [icons] });
        await buildOnLaunch(only.control, 'g');
        expect(only.control.currentJob()).toBeNull();
        expect(only.lines.join('\n')).toMatch(/no folder to build from/);
    });

    it("MAP-88: a folder that exists but holds none of the plugin's files is not built from", async () => {
        fs.rmSync(path.join(home, 'Games', 'g', 'g.bin'));
        const empty = rig({ inputs: [{ label: 'Steam copy', folders: ['~/Games/g'] }] });
        await buildOnLaunch(empty.control, 'g');
        expect(empty.control.currentJob()).toBeNull();
        expect(empty.lines.join('\n')).toMatch(/no folder to build from/);
    });

    it('MAP-84: no route starts a build by itself; the only starts are the existing ones', () => {
        const { control } = rig();
        const posts = control
            .routes()
            .filter(r => r.method === 'POST')
            .map(r => r.path);
        expect(posts).toContain('/api/jobs/start');
        expect(posts.filter(p => /launch|auto|seen/.test(p))).toEqual([]);
    });
});

describe('the player entering a place while a build runs', () => {
    it("MAP-332: the running build of that game is told the place; another game's build, or none, is not", async () => {
        const { control, entered, ends } = rig({ hold: true });
        control.placeEntered('g', 'nobody-building-yet');
        await buildOnLaunch(control, 'g');
        await settle();
        await settle();
        expect(entered).toEqual([]);
        control.placeEntered('h', 'elsewhere');
        control.placeEntered('g', 'temple');
        control.placeEntered('g', 'town');
        expect(entered).toEqual(['temple', 'town']);
        for (const end of ends) end();
        await settle();
        control.placeEntered('g', 'after');
        expect(entered).toEqual(['temple', 'town']);
    });
});

describe('the game a gentle build is for quitting', () => {
    it("MAP-480: the build is told, and reads as an ordinary one; another game's quit, or one after it ended, tells nothing", async () => {
        const { control, hurries, ends } = rig({ hold: true });
        control.gameStopped('g');
        await buildOnLaunch(control, 'g');
        await settle();
        await settle();
        expect(control.currentJob()).toMatchObject({ gentle: true });
        control.gameStopped('h');
        expect(hurries).toEqual([]);
        control.gameStopped('g');
        expect(hurries).toEqual([true]);
        expect(control.currentJob()).toMatchObject({ gentle: false, resting: false });
        control.gameStopped('g');
        expect(hurries).toEqual([true]);
        for (const end of ends) end();
        await settle();
        control.gameStopped('g');
        expect(hurries).toEqual([true]);
    });

    it("MAP-480: a build that is not gentle (the player's press before the game) is told nothing", async () => {
        const { control, hurries } = rig({ hold: true });
        expect(control.startJob('g', '~/Games/g')).toBeNull();
        await settle();
        control.gameStopped('g');
        expect(hurries).toEqual([]);
    });

    it('MAP-481: a game that quits while the worker is not yet started gets an ordinary build', async () => {
        const { control, specs } = rig({ hold: true, live: 'somewhere' });
        expect(control.startJob('g', '~/Games/g')).toBeNull();
        control.gameStopped('g');
        await settle();
        await settle();
        expect(specs[0]?.gentle).toBeFalsy();
        /* every builder thread, and the cog reads an ordinary build */
        expect(builderCount(specs[0]?.gentle === true)).toBe(builderCount(false));
        expect(control.currentJob()?.gentle).toBe(false);
    });
});

describe('deleting a game’s maps, through the real control (SETTINGS-693, 695, 711)', () => {
    const built = () => {
        const out = path.join(home, 'local-assets', 'g');
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, 'manifest.json'), '{}');
        recordRun(out, { outcome: 'done', built: 1, replacedAll: true }, ASSET_CODE, new Date(0));
        return out;
    };

    it('SETTINGS-693: a game whose build is running is refused, another game’s build is not', () => {
        const { control } = rig({ hold: true, second: true });
        expect(control.startJob('g', '~/Games/g')).toBeNull();
        expect(control.deleting.claim('g', control.currentJob())).toBe('building');
        expect(typeof control.deleting.claim('h', control.currentJob())).toBe('function');
    });

    it('SETTINGS-711: while a delete runs no build starts, from the player or on launch, and a second delete is refused', async () => {
        const { control } = rig();
        const release = control.deleting.claim('g', control.currentJob());
        expect(typeof release).toBe('function');
        expect(control.deleting.claim('g', control.currentJob())).toBe('deleting');
        expect(control.startJob('g', '~/Games/g')).toBe('the maps for that game are being deleted');
        await buildOnLaunch(control, 'g');
        expect(control.currentJob()).toBeNull();
        if (typeof release === 'function') release();
        expect(control.startJob('g', '~/Games/g')).toBeNull();
    });

    it('SETTINGS-711: the claim is made at once, before any read, and ends when the delete does, even a failed one', async () => {
        const { control } = rig();
        const out = built();
        const deps = mapsDeleteDepsOf(control);
        const first = deleteMaps(deps, 'g');
        expect(control.deleting.claim('g', control.currentJob())).toBe('deleting');
        await first;
        const again = control.deleting.claim('g', control.currentJob());
        expect(typeof again).toBe('function');
        if (typeof again === 'function') again();
        fs.rmSync(out, { recursive: true });
        fs.writeFileSync(out, 'a file in the folder’s place');
        await deleteMaps(deps, 'g');
        expect(typeof control.deleting.claim('g', control.currentJob())).toBe('function');
    });

    it('SETTINGS-695: after a delete the build on launch starts nothing, and screens are told which game', async () => {
        const { control } = rig();
        built();
        const told: string[] = [];
        control.opts.onAssetsUpdated = id => told.push(id);
        const done = await deleteMaps(mapsDeleteDepsOf(control), 'g');
        expect(done.kind).toBe('deleted');
        expect(told).toEqual(['g']);
        await buildOnLaunch(control, 'g');
        expect(control.currentJob()).toBeNull();
    });
});
