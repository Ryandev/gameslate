import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askableFolder } from '../game-folders/agreed-folders.js';
import { launchRig, type RigOptions } from '../testing/launch-rig.js';
import { buildOnLaunch } from './launch-build.js';

/* A game found running from a folder agreed before its files were kept is asked again, and its
 * maps do not build from the old files meanwhile (SETTINGS-713, GAMEDIR-46, 49). */

let home = '';
let dir = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-launch-renewed-')));
    vi.stubEnv('HOME', home);
    dir = path.join(home, 'Apps', 'game');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'g.bin'), 'x');
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const inputs = [{ label: 'Copy', folders: ['~/Games/g'], files: ['g.bin', 'h.bin'] }];
/* an agreement for g.bin, from before the plugin also declared h.bin, for the folder the game runs from */
const renewed = (opts: RigOptions = {}) =>
    launchRig(home, { agreedFolder: dir, agreedFiles: ['g.bin'], runsFrom: dir, inputs, ...opts });

describe('building a game by itself while its folder is asked again', () => {
    it('SETTINGS-713: nothing starts while the renewed offer is up, though the old files would build', async () => {
        const { control, starts } = renewed();
        await buildOnLaunch(control, 'g');
        await settle();
        expect(starts).toEqual([]);
        expect(control.currentJob()).toBeNull();
    });

    it('SETTINGS-713: a no to the renewed offer lets the build start', async () => {
        const { control, running, starts } = renewed();
        const game = control.ownerOf('g')?.games[0];
        if (!game) throw new Error('no game g');
        const pc = control.opts.gameFolders();
        const offered = running.offer({ pluginId: 'demo', game }, pc, askableFolder(game, pc));
        if (offered.kind !== 'offer') throw new Error('nothing was offered');
        const said = running.answer(
            { pluginId: 'demo', game },
            { id: offered.found.id, use: false },
            pc,
            askableFolder(game, pc),
        );
        expect(said).toBeNull();
        await buildOnLaunch(control, 'g');
        await settle();
        expect(starts).toHaveLength(1);
    });

    it('SETTINGS-713: a game found running from a folder not agreed to builds as before', async () => {
        const { control, starts } = launchRig(home, { runsFrom: dir, inputs });
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        fs.writeFileSync(path.join(home, 'Games', 'g', 'g.bin'), 'x');
        await buildOnLaunch(control, 'g');
        await settle();
        expect(starts).toHaveLength(1);
    });

    it('MAP-662, FIRSTRUN-90: a folder that builds some of the maps waits while the one the game runs from waits for its yes', async () => {
        const wads = path.join(home, 'Games', 'g', 'wads');
        fs.mkdirSync(wads, { recursive: true });
        fs.writeFileSync(path.join(wads, 'g.bin'), 'x');
        const some = [
            { label: 'Own', folders: ['~/Games/g/wads'], files: ['g.bin'], partial: true },
            ...inputs,
        ];
        const gameOf = ({ control }: ReturnType<typeof launchRig>) =>
            control.list(control.opts.gameFolders(), true)[0]?.games[0];
        const asked = launchRig(home, { runsFrom: dir, inputs: some });
        expect(gameOf(asked)?.found?.folder).toBe('~/Apps/game');
        expect(gameOf(asked)?.build?.folder).toBeNull();
        await buildOnLaunch(asked.control, 'g');
        await settle();
        expect(asked.starts).toEqual([]);
        const alone = launchRig(home, { inputs: some });
        expect(gameOf(alone)?.build?.folder).toBe('~/Games/g/wads');
    });
});
