import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull, PluginManifestSchema } from '@mabelguide/sdk';
import {
    askableFolder,
    gameFolderChoices,
    inputLocationFor,
    jobInputsFor,
} from './agreed-folders.js';
import { gameFolderRoots } from './game-folders.js';
import type { ProgramView } from './running-folder.js';
import {
    DATA_FOLDER_WORDS,
    DATA_REFUSED_WORDS,
    declaredPatterns,
    RunningFolders,
} from './running-folders.js';

/* the lows of the review of #436 (GAMEDIR-20 to 22), apart from running-folders.test.ts */

let home = '';
let configDir = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-running-lows-')));
    configDir = path.join(home, 'cfg');
    vi.stubEnv('HOME', home);
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const owner = { pluginId: 'demo', paired: true };
const touch = (...files: string[]) => {
    for (const f of files) {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, 'x');
    }
};

/* one game with a location per list of file patterns */
function rig(...locations: string[][]) {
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
            {
                id: 'g',
                title: 'Game',
                dataFolderEnv: 'SHIP_HOME',
                inputs: locations.map((files, i) => ({
                    label: `Place ${i}`,
                    folders: [`~/Games/g${i}`],
                    files,
                })),
            },
        ],
    });
    const game = manifest.games[0];
    guardNotNull(game, 'the manifest has no game');
    const log: string[] = [];
    let processes: ProgramView = { exePath: () => '/nowhere/none', environment: () => '' };
    const running = new RunningFolders(
        configDir,
        l => log.push(l),
        () => processes,
    );
    return {
        game,
        log,
        running,
        pc: () => gameFolderRoots(home, () => {}, undefined, running),
        run: (exe: string, environment = '') => {
            processes = { exePath: () => exe, environment: () => environment };
            running.seen(game, 4242);
        },
        agree: (dir: string) => {
            fs.mkdirSync(configDir, { recursive: true });
            fs.writeFileSync(
                path.join(configDir, 'game-folders.json'),
                JSON.stringify({
                    agreed: { 'demo/g': [dir] },
                    declined: {},
                    files: { 'demo/g': { [dir]: declaredPatterns(game) } },
                }),
            );
        },
    };
}

describe('GAMEDIR-20: an agreed folder is named in its later refusal', () => {
    it('GAMEDIR-20: a folder that first came from the data variable, then agreed to, is named once it is refused', () => {
        const r = rig(['oot.o2r']);
        const data = path.join(home, 'Apps', 'data');
        touch(path.join(data, 'oot.o2r'));
        r.run('/usr/bin/soh', `SHIP_HOME=${data}\0`);
        const found = r.running.offer(
            { pluginId: 'demo', game: r.game },
            r.pc(),
            askableFolder(r.game, r.pc()),
        );
        expect(found.kind).toBe('offer');
        expect(
            found.kind === 'offer' &&
                r.running.answer(
                    { pluginId: 'demo', game: r.game },
                    { id: found.found.id, use: true },
                    r.pc(),
                    askableFolder(r.game, r.pc()),
                ),
        ).toBeNull();
        fs.rmSync(path.join(data, 'oot.o2r'));
        r.running.gone('g');
        const listed = gameFolderChoices(r.game, r.pc(), owner);
        /* the player saw and approved this name in the offer; GAMEDIR-19 is about a refusal at the offer */
        expect(listed.unoffered).toContainEqual({
            folder: '~/Apps/data',
            reason: '~/Apps/data holds none of the files Game is built from',
        });
        /* a device that is not paired is still told no more than the last part */
        const unpaired = gameFolderChoices(r.game, r.pc(), { ...owner, paired: false });
        expect(unpaired.unoffered).toEqual([{ folder: 'data', reason: 'data is not offered' }]);
        expect(JSON.stringify(unpaired)).not.toContain('Apps');
    });
});

describe('GAMEDIR-21: a data-variable folder with a bad named subfolder', () => {
    it('GAMEDIR-21: is refused in the fixed words, never by its name, its subfolder or the plugin label', () => {
        const r = rig(['oot.o2r', 'mods-secret/*.o2r']);
        const data = path.join(home, 'Apps', 'datavalue');
        touch(path.join(data, 'oot.o2r'), path.join(home, 'elsewhere', 'a.o2r'));
        fs.symlinkSync(path.join(home, 'elsewhere'), path.join(data, 'mods-secret'));
        r.run('/usr/bin/soh', `SHIP_HOME=${data}\0`);
        const listed = gameFolderChoices(r.game, r.pc(), owner);
        expect(listed.found).toBeNull();
        expect(listed.unoffered).toContainEqual({
            folder: DATA_FOLDER_WORDS,
            reason: DATA_REFUSED_WORDS,
        });
        const said = `${JSON.stringify(listed)}\n${r.log.join('\n')}`;
        expect(said).not.toMatch(/datavalue|mods-secret|elsewhere/);
    });
});

describe('GAMEDIR-22: the offer is stricter than the build about a bad subfolder', () => {
    it('GAMEDIR-22: a location with a bad subfolder and no files keeps the folder from being offered, while the build reads the other location', () => {
        const r = rig(['oot.o2r'], ['mods/*.o2r']);
        const dir = path.join(home, 'Apps', 'soh');
        touch(path.join(dir, 'oot.o2r'));
        fs.mkdirSync(path.join(home, 'elsewhere'));
        fs.symlinkSync(path.join(home, 'elsewhere'), path.join(dir, 'mods'));
        /* not asked about: the second location's subfolder leads out, though it holds nothing */
        expect(askableFolder(r.game, r.pc())(dir)).toMatchObject({
            refused: expect.stringMatching(/mods leads outside/),
        });
        /* but once agreed (an earlier yes), the build skips only that location */
        r.agree(dir);
        expect(inputLocationFor(r.game, r.running.aliasOf(dir), r.pc(), 'demo')?.label).toBe(
            'Place 0',
        );
        const alias = gameFolderChoices(r.game, r.pc(), owner).sources[0]?.folder;
        guardNotNull(alias, 'no source offered');
        const built = jobInputsFor(r.game, alias, r.pc(), 'demo');
        expect(built).toMatchObject({
            location: { label: 'Place 0' },
            dir,
            inputs: [path.join(dir, 'oot.o2r')],
        });
    });
});
