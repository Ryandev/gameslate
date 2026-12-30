import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull, PluginManifestSchema } from '@mabelguide/sdk';
import { askableFolder, gameFolderChoices } from './agreed-folders.js';
import { gameFolderRoots } from './game-folders.js';
import { runCandidate } from './running-folder.js';
import { RunningFolders } from './running-folders.js';

/* GAMEDIR-40..43: the folder of a PC game the daemon checked itself, offered once it may be read. */

let home = '';
let configDir = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-run-folder-')));
    configDir = path.join(home, 'cfg');
    vi.stubEnv('HOME', home);
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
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
        {
            id: 'g',
            title: 'Game',
            inputs: [{ label: 'The game', folders: ['~/Games/g'], files: ['oot.o2r'] }],
        },
    ],
});
const game = manifest.games[0];
guardNotNull(game, 'no game');

const rig = () => {
    const log: string[] = [];
    const running = new RunningFolders(
        configDir,
        l => log.push(l),
        () => {
            throw new Error('the process is never asked');
        },
    );
    const pc = () => gameFolderRoots(home, () => {}, undefined, running);
    const choices = () => gameFolderChoices(game, pc(), { pluginId: 'demo', paired: true });
    return { running, pc, log, choices };
};
const put = (...parts: string[]) => {
    const file = path.join(home, ...parts);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
    return path.join(home, ...parts.slice(0, -1), 'soh.exe');
};
const MOVE = "Move the game's folder to ~/Games and start it again.";

describe('GAMEDIR-40: the folder comes from the checked path, and only as a plain absolute one', () => {
    it.each([
        ['C:\\Users\\u\\Games\\soh\\soh.exe', 'C:\\Users\\u\\Games\\soh'],
        ['/home/user/Games/soh/soh.exe', '/home/user/Games/soh'],
    ])('GAMEDIR-40: %s names %s', (exe, folder) => {
        expect(runCandidate(exe).candidates).toEqual([{ source: 'run', folder }]);
    });

    it.each(['soh.exe', '..\\soh.exe', 'C:\\a\\b\u0001\\soh.exe', `/${'a'.repeat(5000)}/soh.exe`])(
        'GAMEDIR-40: %j names no folder',
        exe => {
            expect(runCandidate(exe).candidates).toEqual([]);
        },
    );
});

describe('GAMEDIR-40, 41: offered after the Allow, on its own question', () => {
    it('GAMEDIR-40: nothing is offered until the run is seen, and the process is never asked', () => {
        const r = rig();
        const exe = put('Games', 'soh', 'oot.o2r');
        expect(r.choices().found).toBeNull();
        r.running.seenRun(game, exe);
        expect(r.choices().found).toMatchObject({ folder: '~/Games/soh' });
        expect(r.log).toEqual([]);
    });

    it('GAMEDIR-41: the offer is its own question: agreeing records the real folder, and it is not asked again', () => {
        const r = rig();
        r.running.seenRun(game, put('Apps', 'soh', 'oot.o2r'));
        expect(fs.existsSync(path.join(configDir, 'game-folders.json'))).toBe(false);
        const id = r.choices().found!.id;
        const pc = r.pc();
        expect(
            r.running.answer(
                { pluginId: 'demo', game },
                { id, use: true },
                pc,
                askableFolder(game, pc),
            ),
        ).toBeNull();
        expect(r.running.agreed('demo', 'g')).toEqual([path.join(home, 'Apps', 'soh')]);
        expect(r.choices().found).toBeNull();
    });

    it('GAMEDIR-40: a folder with none of the declared files is not asked about', () => {
        const r = rig();
        fs.mkdirSync(path.join(home, 'Apps', 'soh'), { recursive: true });
        r.running.seenRun(game, path.join(home, 'Apps', 'soh', 'soh.exe'));
        expect(r.choices().found).toBeNull();
    });
});

describe('GAMEDIR-42: a game where the rule refuses it is told what to do, in fixed words', () => {
    it.each(['Downloads', 'Desktop', 'Documents'])('GAMEDIR-42: %s', place => {
        const r = rig();
        r.running.seenRun(game, put(place, 'soh', 'oot.o2r'));
        const { found, unoffered } = r.choices();
        const said = unoffered.map(u => `${u.folder} ${u.reason}`).join('\n');
        expect(found).toBeNull();
        expect(said).toContain(place);
        expect(said).toContain(MOVE);
    });
});

describe('GAMEDIR-40, 42, 43: what a bad or another-source look does', () => {
    it('GAMEDIR-40: a bad new path forgets the old folder, never keeps it', () => {
        const r = rig();
        r.running.seenRun(game, put('Apps', 'soh', 'oot.o2r'));
        expect(r.choices().found).not.toBeNull();
        r.running.seenRun(game, 'soh.exe');
        expect(r.choices().found).toBeNull();
    });

    it('GAMEDIR-42: a program found by the process view in Downloads is never given the move sentence', () => {
        const exe = put('Downloads', 'soh', 'oot.o2r');
        const running = new RunningFolders(
            configDir,
            () => {},
            () => ({
                exePath: () => exe,
                environment: () => '',
            }),
        );
        running.seen(game, 1);
        const pc = gameFolderRoots(home, () => {}, undefined, running);
        const { unoffered } = gameFolderChoices(game, pc, { pluginId: 'demo', paired: true });
        expect(unoffered.map(u => u.reason).join('\n')).toContain('Downloads');
        expect(unoffered.map(u => u.reason).join('\n')).not.toContain(MOVE);
    });
});

describe('GAMEDIR-42: a player whose own folder holds the files is never told to move', () => {
    it('GAMEDIR-42: Downloads beside a ~/Games/g that holds the files: the move is not said', () => {
        const r = rig();
        put('Games', 'g', 'oot.o2r');
        r.running.seenRun(game, put('Downloads', 'soh', 'oot.o2r'));
        const { sources, unoffered, found } = r.choices();
        expect(sources.map(s => s.folder)).toEqual(['~/Games/g']);
        expect(found).toBeNull();
        expect(unoffered.map(u => u.reason).join('\n')).not.toContain(MOVE);
    });

    /* why `sayRefused` needs no carve-out: a look at a run gives one folder, so a refused Downloads
     * is never beside an offered folder from the same look */
    it('GAMEDIR-42: a run names one folder, so a refused one is never beside an offer', () => {
        expect(runCandidate(put('Downloads', 'soh', 'oot.o2r')).candidates).toHaveLength(1);
    });
});

describe('GAMEDIR-43: the folder of a run lasts that run', () => {
    it('GAMEDIR-43: gone forgets it, and an agreement made stays', () => {
        const r = rig();
        r.running.seenRun(game, put('Apps', 'soh', 'oot.o2r'));
        r.running.gone('g');
        expect(r.choices().found).toBeNull();
        r.running.seenRun(game, path.join(home, 'Apps', 'soh', 'soh.exe'));
        const id = r.choices().found!.id;
        const pc = r.pc();
        r.running.answer(
            { pluginId: 'demo', game },
            { id, use: true },
            pc,
            askableFolder(game, pc),
        );
        r.running.gone('g');
        expect(r.running.agreed('demo', 'g')).toHaveLength(1);
    });
});
