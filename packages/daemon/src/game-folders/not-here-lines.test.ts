import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginManifestSchema } from '@gameslate/sdk';
import { FileGrants } from '../plugins/file-grants.js';
import { agreedLines } from './agreed-folders.js';
import { gameFolderRoots } from './game-folders.js';

/* Which of the folders a plugin reads are on this PC (FIRSTRUN-95, FILES-37): said by the PC over all
 * the plugin's games, so the page never calls a folder missing that is there, or found that isn't. */

let home = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-nothere-')));
    vi.stubEnv('HOME', home);
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const game = (id: string, folder: string, files: string[]) => ({
    id,
    title: id,
    inputs: [{ label: id, folders: [folder], files }],
});
const manifest = PluginManifestSchema.parse({
    id: 'demo',
    name: 'Demo plugin',
    version: '1.0.0',
    sdkApi: 3,
    minSdk: '0.15.0',
    testedWith: ['1.0.0'],
    code: { file: 'live.js', sha256: 'a'.repeat(64) },
    assets: { file: 'assets.js', sha256: 'a'.repeat(64) },
    games: [
        game('oot', '~/Games/oot', ['*.o2r']),
        game('twoship', '~/Games/2ship', ['*.o2r']),
        game('empty', '~/Games/empty', ['*.zip']),
        game('absent', '~/Games/absent', ['*.zip']),
        game('modded', '~/Games/modded', ['*.o2r', 'mods/*.o2r', '*/*.gdi']),
    ],
});

const linesOf = (paired: boolean) => {
    const grants = new FileGrants(
        path.join(home, 'grants'),
        () => {},
        () => {},
    );
    const pc = gameFolderRoots(home, () => {}, undefined, undefined);
    return agreedLines(grants.view(manifest), manifest, pc, { paired });
};

/* each folder as "folder/sub", by what the PC says of it */
const marks = (files: ReturnType<typeof linesOf>) =>
    Object.fromEntries(
        (files.places ?? []).map(p => [p.sub === null ? p.folder : `${p.folder}/${p.sub}`, p.here]),
    );
const make = (...at: string[]) => fs.mkdirSync(path.join(home, ...at), { recursive: true });

describe('FIRSTRUN-95: the PC says which folders are on it', () => {
    it("a folder of another of the plugin's games that is there, and one that is there but empty, are not said to be missing; only a folder that does not exist is", () => {
        make('Games', 'oot');
        make('Games', '2ship');
        fs.writeFileSync(path.join(home, 'Games', '2ship', 'x.o2r'), 'x');
        make('Games', 'empty');
        expect(marks(linesOf(true))).toMatchObject({
            '~/Games/oot': true,
            '~/Games/2ship': true,
            '~/Games/empty': true,
            '~/Games/absent': false,
        });
    });

    it('FILES-37: a named subfolder is looked at itself: the folder being there does not make mods found', () => {
        make('Games', 'modded');
        expect(marks(linesOf(true))).toMatchObject({
            '~/Games/modded': true,
            '~/Games/modded/mods': false,
            '~/Games/modded/*': true,
        });
        make('Games', 'modded', 'mods');
        expect(marks(linesOf(true))['~/Games/modded/mods']).toBe(true);
    });

    it('FILES-37: a file that has the folder’s name is no folder', () => {
        make('Games', 'modded');
        fs.writeFileSync(path.join(home, 'Games', 'modded', 'mods'), 'x');
        fs.writeFileSync(path.join(home, 'Games', 'absent'), 'x');
        const said = marks(linesOf(true));
        expect(said['~/Games/modded/mods']).toBe(false);
        expect(said['~/Games/absent']).toBe(false);
    });

    it('a screen that is not paired is told nothing of which folders exist (FIRSTRUN-92), with a folder missing, while a paired one is told', () => {
        make('Games', 'oot');
        expect(marks(linesOf(true))['~/Games/absent']).toBe(false);
        const unpaired = linesOf(false);
        expect(unpaired.places?.length).toBeGreaterThan(0);
        expect(unpaired.places?.filter(p => 'here' in p)).toEqual([]);
        expect(unpaired.lines.length).toBeGreaterThan(0);
    });

    it('where the PC cannot say where it looks, it says nothing of any folder: unknown is not missing', () => {
        const grants = new FileGrants(
            path.join(home, 'grants'),
            () => {},
            () => {},
        );
        const pc = {
            ...gameFolderRoots(home, () => {}, undefined, undefined),
            buildFoldersProblem: 'the list of folders cannot be read',
        };
        const { places } = agreedLines(grants.view(manifest), manifest, pc, { paired: true });
        expect(places?.length).toBeGreaterThan(0);
        expect(places?.filter(p => 'here' in p)).toEqual([]);
    });
});
