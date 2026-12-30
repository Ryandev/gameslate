import fs from 'node:fs';
import path from 'node:path';
import { guardNotNull, type PluginManifest } from '@mabelguide/sdk';
import type { AssetJob, JobResult } from '../assets/job.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { FileGrants } from '../plugins/file-grants.js';
import { PluginControl } from '../plugins/control.js';
import { grantsFor, loaded } from './plugin-control.js';

/*
 * The plugin control the launch build's tests (plugins/build-on-launch*.test.ts) run: a fake
 * worker, a record of the folders the player agreed to, and a game that may be found running.
 */

export const DONE: JobResult = {
    built: 1,
    upToDate: 0,
    failed: 0,
    cancelled: false,
    undeclaredPinCategories: [],
};

export interface RigOptions {
    agreed?: boolean;
    result?: JobResult;
    hold?: boolean;
    inputs?: PluginManifest['games'][number]['inputs'];
    second?: boolean;
    refreshed?: () => void;
    /* where the player is now, for a game being read */
    live?: string;
    /* a folder outside the manifest's that the player agreed to for the game */
    agreedFolder?: string;
    /* the patterns that yes recorded: the one the agreed-folder tests declare unless said, none
     * for an agreement an older build made (GAMEDIR-49) */
    agreedFiles?: string[];
    /* the folder the game is found running from, through its data variable (GAMEDIR-01) */
    runsFrom?: string;
}

/* the loaded plugin with the game the options ask for */
function worldOf(opts: RigOptions) {
    const world = loaded();
    const game = world.plugins[0]?.manifest.games[0];
    guardNotNull(game, 'the loaded plugin has a game');
    if (opts.inputs) game.inputs = opts.inputs;
    if (opts.runsFrom !== undefined) game.dataFolderEnv = 'SHIP_HOME';
    const assets = world.assets.get('g');
    if (opts.second && assets) {
        world.plugins[0]?.manifest.games.push({ ...game, id: 'h' });
        world.assets.set('h', assets);
    }
    return { world, game };
}

/* the folder the player agreed to, as the record of agreed folders holds it (GAMEDIR-45) */
function writeAgreement(configDir: string, agreed: string, patterns: string[]): void {
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
        path.join(configDir, 'game-folders.json'),
        JSON.stringify({
            agreed: { 'demo/g': [agreed] },
            declined: {},
            ...(patterns.length > 0 ? { files: { 'demo/g': { [agreed]: patterns } } } : {}),
        }),
    );
}

export function launchRig(home: string, opts: RigOptions = {}) {
    const configDir = path.join(home, '.config');
    const lines: string[] = [];
    const starts: string[] = [];
    const specs: AssetJob[] = [];
    const ends: Array<() => void> = [];
    /* the places the running build was told of (MAP-332) */
    const entered: Array<string | null> = [];
    /* how often the running build was told its game quit (MAP-480) */
    const hurries: boolean[] = [];
    const { world, game } = worldOf(opts);
    if (opts.agreedFolder !== undefined)
        writeAgreement(configDir, opts.agreedFolder, opts.agreedFiles ?? ['*.bin']);
    const { runsFrom } = opts;
    const running = new RunningFolders(
        configDir,
        () => {},
        () => ({
            exePath: () => '/nowhere/none',
            environment: () => (runsFrom === undefined ? '' : `SHIP_HOME=${runsFrom}\0`),
        }),
    );
    if (runsFrom !== undefined) running.seen(game, 1);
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
                hurry: () => {
                    hurries.push(job.gentle === true);
                },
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
