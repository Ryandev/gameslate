import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginManifestSchema } from '@gameslate/sdk';
import { PluginControl } from '../plugins/control.js';
import { FileGrants } from '../plugins/file-grants.js';
import { PluginSettings } from '../plugins/settings.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { foundFolderPosts, seenProgram } from '../plugins/found-folders.js';
import { loaded } from '../testing/plugin-control.js';
import { posixPlaceProblem } from './folder-host.js';
import { gameFolderRoots } from './game-folders.js';
import { gameFolderChoices, foundFolder, readableInputs } from './input-folders.js';
import { candidateFolders, judgeRunningFolder, type ProgramView } from './running-folder.js';
import {
    FOLDERS_DAMAGED,
    FOLDERS_UNWRITABLE,
    NOT_THE_OFFER,
    RunningFolders,
    MAX_AGREED_PER_GAME,
} from './running-folders.js';
import { windowsPlaceProblem } from './windows-rule.js';

let home = '';
let configDir = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-running-')));
    configDir = path.join(home, 'cfg');
    vi.stubEnv('HOME', home);
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const env = (...pairs: string[]) => pairs.join('\0');
const view = (exe: string, environment = ''): ProgramView => ({
    exePath: () => exe,
    environment: () => environment,
});
const folders = (candidates: ReturnType<typeof candidateFolders>) =>
    candidates.candidates.map(c => `${c.source}:${c.folder}`);

describe('where a candidate comes from (GAMEDIR-01, 02)', () => {
    it('GAMEDIR-01: the program file holds the folder; nothing else of the process is asked', () => {
        const asked: string[] = [];
        const spy: ProgramView = {
            exePath: () => (asked.push('exe'), '/home/u/Apps/soh/soh'),
            environment: () => (asked.push('env'), env('HOME=/home/u', 'DATA=/home/u/x')),
        };
        expect(folders(candidateFolders(spy, undefined))).toEqual(['program:/home/u/Apps/soh']);
        expect(asked.sort()).toEqual(['env', 'exe']);
    });

    it('GAMEDIR-01: an AppImage counts only for a program inside the AppDir it mounted', () => {
        const appImage = env('APPDIR=/tmp/.mount_sohAB', 'APPIMAGE=/home/u/Apps/soh/soh.AppImage');
        expect(
            folders(candidateFolders(view('/tmp/.mount_sohAB/usr/bin/soh', appImage), undefined)),
        ).toEqual(['appimage:/home/u/Apps/soh']);
        /* a game a launcher started inherits APPIMAGE, but its own file is elsewhere */
        expect(
            folders(candidateFolders(view('/home/u/Games/other/other', appImage), undefined)),
        ).toEqual(['program:/home/u/Games/other']);
    });

    it('GAMEDIR-01: the declared variable names one more folder; no other variable does', () => {
        const environment = env('SHIP_HOME=/home/u/data/soh', 'OTHER=/home/u/secret');
        const got = candidateFolders(view('/home/u/Apps/soh/soh', environment), 'SHIP_HOME');
        expect(folders(got)).toEqual(['program:/home/u/Apps/soh', 'data-env:/home/u/data/soh']);
        expect(folders(candidateFolders(view('/a/b/c', environment), undefined))).toEqual([
            'program:/a/b',
        ]);
    });

    it.each([
        ['a relative value', 'SHIP_HOME=data'],
        ['a home shorthand', 'SHIP_HOME=~/data'],
        ['a variable reference', 'SHIP_HOME=$HOME/data'],
        ['a control character', 'SHIP_HOME=/home/u/da\nta'],
        ['a very long value', `SHIP_HOME=/${'a'.repeat(5000)}`],
    ])('GAMEDIR-01: the declared variable holding %s is no candidate', (_name, pair) => {
        expect(folders(candidateFolders(view('/a/b/c', pair), 'SHIP_HOME'))).toEqual([
            'program:/a/b',
        ]);
    });

    it('GAMEDIR-01: a variable name outside the schema is never looked up', () => {
        expect(folders(candidateFolders(view('/a/b/c', 'ship_home=/x/y'), 'ship_home'))).toEqual([
            'program:/a/b',
        ]);
    });

    it('GAMEDIR-02: what the system will not say proposes nothing and is said, never guessed', () => {
        const refusing: ProgramView = {
            exePath: () => {
                throw new Error("windows can't exePath: it needs the process opened");
            },
            environment: () => {
                throw new Error("windows can't environment");
            },
        };
        const got = candidateFolders(refusing, 'SHIP_HOME');
        expect(got.candidates).toEqual([]);
        expect(got.notes.join('\n')).toMatch(/can't tell where the program's file is/);
        expect(got.notes.join('\n')).toMatch(/can't tell the program's environment/);
        expect(
            candidateFolders(view('/home/u/Apps/soh/soh (deleted)'), undefined).candidates,
        ).toEqual([]);
    });

    it('GAMEDIR-02: the log never holds an environment value', () => {
        const got = candidateFolders(
            view('/a/b/c', 'TOKEN=hunter2\0SHIP_HOME=relative'),
            'SHIP_HOME',
        );
        expect(JSON.stringify(got)).not.toContain('hunter2');
        expect(JSON.stringify(got.notes)).not.toContain('relative');
    });
});

describe('what may be proposed (GAMEDIR-04, 05)', () => {
    it.each([
        ['/home/u', '/home/u/Games/soh', null],
        ['/home/u', '/home/u/soh', null],
        ['/home/u', '/home/u/Downloads', /Downloads/],
        ['/home/u', '/home/u/Downloads/soh', /Downloads/],
        ['/home/u', '/home/u/downloads', /downloads/],
        ['/home/u', '/home/u/.config/soh', /hidden/],
        ['/home/u', '/home/u/.local/share/soh', /hidden/],
        ['/home/u', '/home/u/.local/share/Steam/steamapps/common/G', null],
        ['/home/u', '/home/u/.config/x/steamapps/common/G', /hidden/],
        ['/home/u', '/usr/bin', /not a place/],
        ['/home/u', '/', /not a place/],
        ['/home/u', '/tmp/.mount_soh', /not a place/],
        ['/home/u', '/var/lib/x', /not a place/],
        ['/home/u', '/home', /not a place/],
        ['/home/u', '/home/other/soh', /not a place/],
        ['/home/u', '/opt/soh', null],
        ['/home/u', '/mnt/disk', /whole disk/],
        ['/home/u', '/mnt/disk/games/soh', null],
        ['/home/u', '/mnt/disk/home/other', /copy of a home/],
        ['/home/u', '/mnt/c/Users/me/Documents', /copy of a home/],
        ['/home/u', '/media/u/SD', /whole disk/],
        ['/home/u', '/media/u/SD/games', null],
        ['/home/u', '/media/other/SD/games', /another account/],
        ['/home/u', '/run/media/u/SD', /whole disk/],
        ['/home/u', '/run/media/u/SD/Emulation/soh', null],
    ])('GAMEDIR-05: on Linux %s: %s', (homeFolder, folder, problem) => {
        expect(posixPlaceProblem(folder, homeFolder) ?? '').toMatch(problem ?? /^$/);
    });

    it("GAMEDIR-04: the player's own folders named by user-dirs.dirs are refused whatever the language", () => {
        fs.mkdirSync(path.join(home, '.config'));
        fs.writeFileSync(
            path.join(home, '.config', 'user-dirs.dirs'),
            'XDG_DOWNLOAD_DIR="$HOME/Téléchargements"\nXDG_DOCUMENTS_DIR="$HOME/Dokumente"\n',
        );
        expect(posixPlaceProblem(`${home}/Téléchargements/soh`, home)).toMatch(/Téléchargements/);
        expect(posixPlaceProblem(`${home}/dokumente`, home)).toMatch(/dokumente/);
        expect(posixPlaceProblem(`${home}/Games/soh`, home)).toBeNull();
    });

    it.each([
        ['c:\\Program Files', /every program/],
        ['C:\\Program Files (x86)', /every program/],
        ['C:\\ProgramData', /every program/],
        ['C:\\Program Files\\Soh', null],
        ['D:\\Games\\Soh', null],
        ['C:\\Users\\other\\soh', /another account/],
        ['C:\\Users\\me\\soh', null],
    ])('GAMEDIR-05: on Windows %s', (folder, problem) => {
        const rule = `/${folder.replace(/\\/g, '/').toLowerCase()}`;
        expect(windowsPlaceProblem(rule, '/c:/users/me', {}) ?? '').toMatch(problem ?? /^$/);
    });
});

/* ---- on a disk: a game folder holding the files its plugin declares ---- */

const manifestOf = (files: string[], extra: Record<string, unknown> = {}) =>
    PluginManifestSchema.parse({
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
                inputs: [{ label: 'The game', folders: ['~/Games/g'], files, ...extra }],
            },
        ],
    });

const touch = (...files: string[]) => {
    for (const f of files) {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, 'x');
    }
};

function rig(files = ['oot.o2r'], extra: Record<string, unknown> = {}) {
    const manifest = manifestOf(files, extra);
    const game = manifest.games[0];
    const log: string[] = [];
    let processes: ProgramView = view('/nowhere/none');
    const running = new RunningFolders(
        configDir,
        l => log.push(l),
        () => processes,
    );
    const pc = () => gameFolderRoots(home, () => {}, undefined, running);
    return {
        manifest,
        game,
        running,
        pc,
        log,
        run: (exe: string, environment = '') => {
            processes = view(exe, environment);
            running.seen(game, 4242);
        },
    };
}

describe('judging a folder (GAMEDIR-03..06)', () => {
    it('GAMEDIR-04: the home folder, its parent and a root are refused, with a reason', () => {
        const { pc } = rig();
        for (const folder of [home, path.dirname(home), '/']) {
            expect(judgeRunningFolder(folder, pc()).kind).toBe('refused');
        }
    });

    it('GAMEDIR-04: the home folder is refused through a link that leads to it', () => {
        const { pc } = rig();
        fs.mkdirSync(path.join(home, 'Apps'));
        fs.symlinkSync(home, path.join(home, 'Apps', 'here'));
        expect(judgeRunningFolder(path.join(home, 'Apps', 'here'), pc())).toMatchObject({
            kind: 'refused',
        });
    });

    it.each([
        ['.ssh', /SSH keys/],
        ['Downloads', /Downloads/],
        ['.config/gameslate', /GameSlate/],
    ])('GAMEDIR-03: a game folder that is a link into ~/%s is refused as that', (name, why) => {
        const { pc } = rig();
        fs.mkdirSync(path.join(home, name), { recursive: true });
        fs.mkdirSync(path.join(home, 'Apps'));
        fs.symlinkSync(path.join(home, name), path.join(home, 'Apps', 'soh'));
        const got = judgeRunningFolder(path.join(home, 'Apps', 'soh'), pc());
        expect(got.kind).toBe('refused');
        expect(got.kind === 'refused' && got.reason).toMatch(why);
    });

    it('GAMEDIR-04: a folder holding a never-readable place is refused', () => {
        const { pc } = rig();
        fs.mkdirSync(path.join(home, 'Apps', '.ssh'), { recursive: true });
        expect(judgeRunningFolder(path.join(home, 'Apps'), pc())).toMatchObject({
            kind: 'ok',
        });
        /* a parent of the keys: the home folder holds them */
        expect(judgeRunningFolder(home, pc()).kind).toBe('refused');
    });

    it('GAMEDIR-04: a plain file is no folder', () => {
        const { pc } = rig();
        touch(path.join(home, 'Apps', 'soh'));
        expect(judgeRunningFolder(path.join(home, 'Apps', 'soh'), pc()).kind).toBe('refused');
    });
});

describe('shown, agreed, remembered (GAMEDIR-06..11)', () => {
    const game = path.join('Apps', 'soh');
    const exe = () => path.join(home, game, 'soh');

    it('GAMEDIR-06, 07: a folder is found only when it holds a declared file, and is named without its path', () => {
        const r = rig();
        r.run(exe());
        expect(foundFolder(r.game, r.pc())).toBeNull();
        touch(path.join(home, game, 'oot.o2r'));
        expect(foundFolder(r.game, r.pc())).toMatchObject({ folder: '~/Apps/soh' });
    });

    it('GAMEDIR-06: a plugin declaring every file is given no folder a program runs from', () => {
        const r = rig(['*']);
        touch(path.join(home, game, 'oot.o2r'));
        r.run(exe());
        expect(foundFolder(r.game, r.pc())).toBeNull();
    });

    it('GAMEDIR-07: nothing is remembered, offered or read before the player agrees', () => {
        const r = rig();
        touch(path.join(home, game, 'oot.o2r'));
        r.run(exe());
        expect(foundFolder(r.game, r.pc())).not.toBeNull();
        expect(fs.existsSync(path.join(configDir, 'game-folders.json'))).toBe(false);
        expect(gameFolderChoices(r.game, r.pc()).sources).toEqual([]);
    });

    it('GAMEDIR-08: agreeing records the real folder, offers it by a name with no path, and reads only the declared files', () => {
        const r = rig();
        touch(path.join(home, game, 'oot.o2r'), path.join(home, game, 'soh.cfg'));
        r.run(exe());
        const id = foundFolder(r.game, r.pc())!.id;
        expect(r.running.answer(r.game, { id, use: true }, r.pc(), () => true)).toBeNull();
        const [source] = gameFolderChoices(r.game, r.pc()).sources;
        expect(source).toMatchObject({ label: 'The game', shown: '~/Apps/soh' });
        expect(source?.folder).toMatch(/^@[0-9a-f]{16}$/);
        const read = readableInputs(source.folder, r.game.inputs[0], r.pc());
        expect(typeof read).not.toBe('string');
        expect(typeof read !== 'string' && read.inputs).toEqual([path.join(home, game, 'oot.o2r')]);
        /* once agreed it is no longer an open question */
        expect(foundFolder(r.game, r.pc())).toBeNull();
        expect(fs.readFileSync(path.join(configDir, 'game-folders.json'), 'utf8')).toContain(
            path.join(home, game),
        );
    });

    it('GAMEDIR-08: an answer naming anything but the offer on screen records nothing', () => {
        const r = rig();
        touch(path.join(home, game, 'oot.o2r'));
        r.run(exe());
        expect(r.running.answer(r.game, { id: 'not-the-id', use: true }, r.pc(), () => true)).toBe(
            NOT_THE_OFFER,
        );
        expect(r.running.answer(r.game, { id: '/etc', use: true }, r.pc(), () => true)).toBe(
            NOT_THE_OFFER,
        );
        expect(fs.existsSync(path.join(configDir, 'game-folders.json'))).toBe(false);
        /* a path in a request is not a name for a folder either */
        const choices = gameFolderChoices(r.game, r.pc());
        expect(choices.sources).toEqual([]);
        expect(readableInputs(path.join(home, game), r.game.inputs[0], r.pc())).toMatch(
            /not offered/,
        );
    });

    it('GAMEDIR-08: the offer is judged again when answered: a folder that turned into a link out is not agreed', () => {
        const r = rig();
        touch(path.join(home, game, 'oot.o2r'));
        r.run(exe());
        const id = foundFolder(r.game, r.pc())!.id;
        fs.mkdirSync(path.join(home, '.ssh'));
        touch(path.join(home, '.ssh', 'oot.o2r'));
        fs.rmSync(path.join(home, game), { recursive: true });
        fs.symlinkSync(path.join(home, '.ssh'), path.join(home, game));
        expect(r.running.answer(r.game, { id, use: true }, r.pc(), () => true)).toBe(NOT_THE_OFFER);
    });

    it('GAMEDIR-08: "Not this one" is remembered, so it is not asked again', () => {
        const r = rig();
        touch(path.join(home, game, 'oot.o2r'));
        r.run(exe());
        const id = foundFolder(r.game, r.pc())!.id;
        expect(r.running.answer(r.game, { id, use: false }, r.pc(), () => true)).toBeNull();
        r.run(exe());
        expect(foundFolder(r.game, r.pc())).toBeNull();
        expect(gameFolderChoices(r.game, r.pc()).sources).toEqual([]);
    });

    it('GAMEDIR-09: an agreed folder is judged again at each listing, and is said not offered with why', () => {
        const r = rig();
        touch(path.join(home, game, 'oot.o2r'));
        r.run(exe());
        r.running.answer(
            r.game,
            { id: foundFolder(r.game, r.pc())!.id, use: true },
            r.pc(),
            () => true,
        );
        expect(gameFolderChoices(r.game, r.pc()).sources).toHaveLength(1);
        /* emptied */
        fs.rmSync(path.join(home, game, 'oot.o2r'));
        const emptied = gameFolderChoices(r.game, r.pc());
        expect(emptied.sources).toEqual([]);
        expect(emptied.unoffered[0]?.reason).toMatch(/holds none of the files Game/);
        expect(JSON.stringify(emptied)).not.toContain(home);
        /* turned into a link to the SSH keys */
        fs.rmSync(path.join(home, game), { recursive: true });
        fs.mkdirSync(path.join(home, '.ssh'));
        touch(path.join(home, '.ssh', 'oot.o2r'));
        fs.symlinkSync(path.join(home, '.ssh'), path.join(home, game));
        const linked = gameFolderChoices(r.game, r.pc());
        expect(linked.sources).toEqual([]);
        expect(linked.unoffered[0]?.reason).toMatch(/SSH keys/);
    });

    it('GAMEDIR-06: a named subfolder that leads out of the folder keeps it from being offered', () => {
        const r = rig(['oot.o2r', 'mods/*.o2r']);
        touch(path.join(home, game, 'oot.o2r'), path.join(home, 'elsewhere', 'a.o2r'));
        fs.symlinkSync(path.join(home, 'elsewhere'), path.join(home, game, 'mods'));
        r.run(exe());
        expect(foundFolder(r.game, r.pc())).toMatchObject({ folder: '~/Apps/soh' });
        const id = foundFolder(r.game, r.pc())!.id;
        r.running.answer(r.game, { id, use: true }, r.pc(), () => true);
        const choices = gameFolderChoices(r.game, r.pc());
        expect(choices.sources).toEqual([]);
        expect(choices.unoffered[0]?.reason).toMatch(/mods leads outside/);
    });

    it('GAMEDIR-10: a folder holding the files comes ahead of a manifest folder holding none', () => {
        const r = rig();
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        touch(path.join(home, game, 'oot.o2r'));
        expect(gameFolderChoices(r.game, r.pc()).sources.map(s => s.folder)).toEqual(['~/Games/g']);
        r.run(exe());
        r.running.answer(
            r.game,
            { id: foundFolder(r.game, r.pc())!.id, use: true },
            r.pc(),
            () => true,
        );
        const sources = gameFolderChoices(r.game, r.pc()).sources;
        expect(sources.map(s => s.shown ?? s.folder)).toEqual(['~/Apps/soh']);
        /* with files in both, the manifest's comes first */
        touch(path.join(home, 'Games', 'g', 'oot.o2r'));
        expect(gameFolderChoices(r.game, r.pc()).sources.map(s => s.shown ?? s.folder)).toEqual([
            '~/Games/g',
            '~/Apps/soh',
        ]);
    });

    it('GAMEDIR-09: a fifth agreement replaces the oldest', () => {
        const r = rig();
        const dirs = Array.from({ length: MAX_AGREED_PER_GAME + 1 }, (_v, i) =>
            path.join(home, 'Apps', `soh${i}`),
        );
        for (const d of dirs) {
            touch(path.join(d, 'oot.o2r'));
            r.run(path.join(d, 'soh'));
            r.running.answer(
                r.game,
                { id: foundFolder(r.game, r.pc())!.id, use: true },
                r.pc(),
                () => true,
            );
        }
        expect(r.running.agreed('g')).toEqual(dirs.slice(1));
    });

    it("GAMEDIR-04: GameSlate's own folder, wherever it is kept, is never proposed", () => {
        const r = rig();
        touch(path.join(configDir, 'oot.o2r'));
        r.run(path.join(configDir, 'soh'));
        expect(foundFolder(r.game, r.pc())).toBeNull();
    });

    it('GAMEDIR-11: a damaged record offers nothing, says so, and is not overwritten', () => {
        const r = rig();
        touch(path.join(home, game, 'oot.o2r'));
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(path.join(configDir, 'game-folders.json'), '{not json');
        r.run(exe());
        expect(r.running.problem()).toBe(FOLDERS_DAMAGED);
        expect(foundFolder(r.game, r.pc())).toBeNull();
        expect(gameFolderChoices(r.game, r.pc()).sources).toEqual([]);
        expect(r.running.answer(r.game, { id: 'x', use: true }, r.pc(), () => true)).toBe(
            NOT_THE_OFFER,
        );
        expect(fs.readFileSync(path.join(configDir, 'game-folders.json'), 'utf8')).toBe(
            '{not json',
        );
        expect(r.log.join('\n')).toContain(FOLDERS_DAMAGED);
    });

    it('GAMEDIR-11: an agreement that cannot be saved is refused, and nothing is held in memory', () => {
        const r = rig();
        touch(path.join(home, game, 'oot.o2r'));
        fs.mkdirSync(path.join(configDir, 'game-folders.json.tmp'), { recursive: true });
        r.run(exe());
        const id = foundFolder(r.game, r.pc())!.id;
        expect(r.running.answer(r.game, { id, use: true }, r.pc(), () => true)).toBe(
            FOLDERS_UNWRITABLE,
        );
        expect(r.running.agreed('g')).toEqual([]);
    });
});

/* ---- through the plugin control: the route, the cog's listing, a build ---- */

const answer = (c: PluginControl, gameId: string, id: string, use: boolean) =>
    foundFolderPosts(c)['/api/plugins/game-folder']?.({ gameId, id, use });

describe('the plugin control (GAMEDIR-07, 08, 10)', () => {
    it("GAMEDIR-12: the process view is the OS layer's, so the folder search names no OS", () => {
        const src = fs.readFileSync(path.join(import.meta.dirname, 'running-folder.ts'), 'utf8');
        expect(src).not.toMatch(/process\.platform|'win32'|\/proc\//);
    });

    function controlWith(r: ReturnType<typeof rig>) {
        const l = loaded();
        l.plugins = [{ manifest: r.manifest, dir: '/nowhere' }];
        const grants = new FileGrants(path.join(home, 'grants'), () => {});
        grants.acceptAll(r.manifest);
        const started: Array<{ inputs: string[] }> = [];
        const c = new PluginControl({
            loaded: l,
            fileGrants: grants,
            startAssetJob: (_entry, job) => {
                started.push({ inputs: [...job.inputs] });
                return {
                    done: Promise.resolve({
                        built: 1,
                        upToDate: 0,
                        failed: 0,
                        cancelled: false,
                        undeclaredPinCategories: [],
                    }),
                    cancel: () => {},
                };
            },
            downloads: { fileFor: () => Promise.reject(new Error('none')) },
            settings: new PluginSettings(path.join(home, 'settings')),
            blocks: new ReadingBlocks(path.join(home, 'settings'), () => {}),
            reading: () => ({ records: [], activeGame: null }),
            coreVersion: '2.0.0',
            entryFile: '/not-run-by-these-tests',
            localAssetsDir: path.join(home, 'local-assets'),
            onLiveSources: () => {},
            onAssetsUpdated: () => {},
            log: () => {},
            gameFolders: r.pc,
            refreshFolders: () => Promise.resolve(),
        });
        return { c, started };
    }

    it('GAMEDIR-07, 08: the listing carries the found folder as shown; a yes through the route offers it; a build reads it', async () => {
        const r = rig();
        const dir = path.join(home, 'Apps', 'soh');
        touch(path.join(dir, 'oot.o2r'), path.join(dir, 'soh.cfg'));
        const { c, started } = controlWith(r);
        c.setFeature('demo', 'assets', true);
        seenProgram(c, { gameId: 'g', pid: 1 }, () => {});
        expect(c.listing().plugins[0]?.games[0]?.found).toBeNull();
        r.run(path.join(dir, 'soh'));
        seenProgram(c, { gameId: 'g', pid: 1 }, () => {});
        const found = c.listing().plugins[0]?.games[0]?.found;
        expect(found?.folder).toBe('~/Apps/soh');
        expect(JSON.stringify(c.listing())).not.toContain(home);
        expect(answer(c, 'g', 'wrong', true)).toBe(NOT_THE_OFFER);
        expect(answer(c, 'g', found!.id, true)).toBeNull();
        const [source] = c.listing().plugins[0]?.games[0]?.sources ?? [];
        expect(source?.shown).toBe('~/Apps/soh');
        expect(JSON.stringify(c.listing())).not.toContain(home);
        expect(c.startJob('g', source.folder)).toBeNull();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(started).toEqual([{ inputs: [path.join(dir, 'oot.o2r')] }]);
        /* a path is never a way in */
        expect(c.startJob('g', dir)).toMatch(/not offered/);
        expect(c.startJob('g', '@0000000000000000')).toMatch(/not offered/);
    });

    it('GAMEDIR-08: a game no plugin offers a folder for refuses an answer', () => {
        const r = rig();
        const { c } = controlWith(r);
        expect(answer(c, 'nothing', 'x', true)).toMatch(/nothing offers/);
    });
});
