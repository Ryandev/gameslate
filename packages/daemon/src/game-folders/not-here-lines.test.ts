import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginManifestSchema } from '@gameslate/sdk';
import { FileGrants } from '../plugins/file-grants.js';
import { agreedLines } from './agreed-folders.js';
import { gameFolderRoots } from './game-folders.js';

/* Which of a plugin's file lines name a folder that is not on this PC (FIRSTRUN-95): said by the PC
 * over all the plugin's games, so the page never calls a folder missing that is there. */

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

describe('FIRSTRUN-95: the PC says which lines name a folder that is not on it', () => {
    it("a folder of another of the plugin's games that is there, and one that is there but empty, are not said to be missing; only a folder that does not exist is", () => {
        fs.mkdirSync(path.join(home, 'Games', 'oot'), { recursive: true });
        fs.mkdirSync(path.join(home, 'Games', '2ship'), { recursive: true });
        fs.writeFileSync(path.join(home, 'Games', '2ship', 'x.o2r'), 'x');
        fs.mkdirSync(path.join(home, 'Games', 'empty'), { recursive: true });
        const files = linesOf(true);
        expect(files.lines.map(l => l.folder).sort()).toEqual([
            '~/Games/2ship',
            '~/Games/absent',
            '~/Games/empty',
            '~/Games/oot',
        ]);
        expect(files.notHere).toEqual(['~/Games/absent']);
    });

    it('a screen that is not paired is told nothing of which folders exist (FIRSTRUN-92): no notHere, with a folder missing, while a paired one is told', () => {
        fs.mkdirSync(path.join(home, 'Games', 'oot'), { recursive: true });
        expect(linesOf(true).notHere).toContain('~/Games/absent');
        const unpaired = linesOf(false);
        expect(unpaired.notHere).toBeUndefined();
        expect(unpaired.lines.length).toBeGreaterThan(0);
    });

    it('where the PC cannot say where it looks, it says nothing of any line: unknown is not missing', () => {
        const grants = new FileGrants(
            path.join(home, 'grants'),
            () => {},
            () => {},
        );
        const pc = {
            ...gameFolderRoots(home, () => {}, undefined, undefined),
            buildFoldersProblem: 'the list of folders cannot be read',
        };
        expect(
            agreedLines(grants.view(manifest), manifest, pc, { paired: true }).notHere,
        ).toBeUndefined();
    });
});
