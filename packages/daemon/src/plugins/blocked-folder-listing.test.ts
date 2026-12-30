import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { NOT_THIS_GAMES_FOLDER } from '../attach/permission-writes.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { grantsFor, loaded } from '../testing/plugin-control.js';
import { PluginControl } from './control.js';

/* what a blocked agreed folder looks like to a device: this start's alias, never its path
 * (GAMEDIR-44), and a name only a saved block may hold is no name a device can use (GAMEDIR-30) */

let home = '';
let dir = '';
let configDir = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-blocked-listing-')));
    vi.stubEnv('HOME', home);
    configDir = path.join(home, '.config');
    fs.mkdirSync(configDir, { recursive: true });
    dir = path.join(home, 'Apps', 'game');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'g.bin'), 'x');
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const unsalted = (d: string) =>
    `@${crypto.createHash('sha256').update(d).digest('hex').slice(0, 16)}`;
const agree = (dirs: string[]) =>
    fs.writeFileSync(
        path.join(configDir, 'game-folders.json'),
        JSON.stringify({
            agreed: { 'demo/g': dirs },
            declined: {},
            /* agreed for the one pattern the game declares below (GAMEDIR-45) */
            files: { 'demo/g': Object.fromEntries(dirs.map(d => [d, ['*.bin']])) },
        }),
    );

function rig() {
    agree([dir]);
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
    });
    return { control, running };
}

const answer = (control: PluginControl) => JSON.stringify(control.listing(false));
const saved = () => fs.readFileSync(path.join(configDir, 'reading-blocks.json'), 'utf8');

describe('GAMEDIR-44: GET /api/plugins and a blocked agreed folder', () => {
    it('GAMEDIR-44: a blocked folder still offered is left out of the blocks, and nothing in the answer holds its path', () => {
        const { control, running } = rig();
        expect(control.setFolderBlocked(running.aliasOf(dir), true)).toBeNull();
        expect(saved()).toContain(dir);
        expect(control.listing(false).blocks.folders).toEqual([]);
        expect(answer(control)).not.toContain(dir);
        expect(answer(control)).not.toContain(home);
    });

    it('GAMEDIR-44: a saved folder no plugin offers now goes out by this start alias, never its path, and can be switched on from there', () => {
        const { control, running } = rig();
        expect(control.setFolderBlocked(running.aliasOf(dir), true)).toBeNull();
        agree([]);
        const shown = control.listing(false).blocks.folders;
        expect(shown).toEqual([running.aliasOf(dir)]);
        expect(answer(control)).not.toContain(dir);
        expect(answer(control)).not.toContain(home);
        expect(control.setFolderBlocked(running.aliasOf(dir), false)).toBeNull();
        expect(saved()).not.toContain(dir);
        expect(control.listing(false).blocks.folders).toEqual([]);
    });

    it('SETTINGS-297: a folder blocked by a link’s name is one row when nothing offers it, and its switch clears both', () => {
        const { control } = rig();
        const link = path.join(home, 'Games', 'link');
        fs.mkdirSync(path.dirname(link), { recursive: true });
        fs.symlinkSync(dir, link);
        agree([]);
        for (const folders of [
            ['~/Games/link', dir],
            [dir, '~/Games/link'],
        ]) {
            fs.writeFileSync(
                path.join(configDir, 'reading-blocks.json'),
                JSON.stringify({ games: [], folders }),
            );
            expect(control.listing(false).blocks.folders).toEqual(['~/Games/link']);
            expect(answer(control)).not.toContain(dir);
            expect(control.setFolderBlocked('~/Games/link', false)).toBeNull();
            expect(control.listing(false).blocks.folders).toEqual([]);
            expect(saved()).not.toContain('Apps');
        }
    });

    it('GAMEDIR-44: an old unsalted block of a folder no plugin offers goes out by this start alias too', () => {
        const { control, running } = rig();
        fs.writeFileSync(
            path.join(configDir, 'reading-blocks.json'),
            JSON.stringify({ games: [], folders: [unsalted(dir)] }),
        );
        expect(control.listing(false).blocks.folders).toEqual([]);
        agree([]);
        /* the agreement is gone, so the old name names nothing: it is shown as it is, not a path */
        expect(answer(control)).not.toContain(dir);
        expect(running.aliasOf(dir)).not.toBe(unsalted(dir));
    });
});

describe('GAMEDIR-30: the unsalted name is no name a device can use', () => {
    it('GAMEDIR-30: a right and a wrong guess of an unsalted name get the same answer from the block-folder route', () => {
        const { control } = rig();
        const wrong = path.join(home, 'Apps', 'nothing-here');
        for (const blocked of [true, false]) {
            const right = control.setFolderBlocked(unsalted(dir), blocked);
            const guess = control.setFolderBlocked(unsalted(wrong), blocked);
            expect(guess).toBe(right);
        }
        expect(control.setFolderBlocked(unsalted(dir), true)).toBe(NOT_THIS_GAMES_FOLDER);
        expect(control.listing(false).blocks.folders).toEqual([]);
        expect(saved()).not.toContain('@');
    });
});
