import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordRun } from '../assets/build-record.js';
import type { JobResult } from '../assets/job.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { ASSET_CODE, grantsFor, loaded } from '../testing/plugin-control.js';
import { PluginControl } from './control.js';
import { buildOnLaunch } from './launch-build.js';
import { FileGrants } from './file-grants.js';
import { PluginSettings } from './settings.js';

/* A game's maps build by themselves when it launches, once the player has agreed (MAP-80..84). */

let home = '';
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-launch-'));
    vi.stubEnv('HOME', home);
    fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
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

function rig(opts: { agreed?: boolean; result?: JobResult; hold?: boolean } = {}) {
    const configDir = path.join(home, '.config');
    const lines: string[] = [];
    const starts: string[] = [];
    const control = new PluginControl({
        loaded: loaded(),
        fileGrants:
            opts.agreed === false
                ? new FileGrants(configDir, () => {})
                : grantsFor(configDir, loaded()),
        startAssetJob: (_entry, job) => {
            starts.push(job.inputRoot ?? '');
            const result = opts.result ?? DONE;
            /* held: the worker is still running when the test looks */
            const done = opts.hold ? new Promise<JobResult>(() => {}) : Promise.resolve(result);
            return { done, cancel: () => {} };
        },
        downloads: { fileFor: () => Promise.reject(new Error('no downloads')) },
        settings: new PluginSettings(configDir),
        blocks: new ReadingBlocks(configDir, () => {}),
        reading: () => ({ records: [], activeGame: null }),
        coreVersion: '2.0.0',
        entryFile: '/not-run-by-these-tests',
        localAssetsDir: path.join(home, 'local-assets'),
        onLiveSources: () => {},
        onAssetsUpdated: () => {},
        log: line => lines.push(line),
        gameFolders: () => gameFolderRoots(home, () => {}),
        refreshFolders: () => Promise.resolve(),
    });
    return { control, lines, starts };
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
        expect(lines).toEqual([]);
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
        expect(lines).toEqual([]);
    });

    it('MAP-83: a blocked game or a blocked folder starts nothing', async () => {
        const blockedGame = rig();
        blockedGame.control.setGameBlocked('g', true);
        await buildOnLaunch(blockedGame.control, 'g');
        expect(blockedGame.control.currentJob()).toBeNull();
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
        expect(all.lines.join('\n')).toMatch(/no folder to build from/);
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
        await buildOnLaunch(control, 'g');
        await settle();
        expect(control.currentJob()?.state).toBe('running');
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
