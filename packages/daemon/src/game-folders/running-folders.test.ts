import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull, PluginManifestSchema, type PluginManifest } from '@gameslate/sdk';
import { PluginControl } from '../plugins/control.js';
import { FileGrants } from '../plugins/file-grants.js';
import { ConsentDesk } from '../attach/consent-desk.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { ReadingConsents } from '../attach/reading-consents.js';
import {
    fileGrantsForgettingFolders,
    foundFolderPosts,
    programGone,
    seenProgram,
} from '../plugins/found-folders.js';
import { loaded } from '../testing/plugin-control.js';
import { posixPlaceProblem } from './folder-host.js';
import { gameFolderRoots, type PcGameFolders } from './game-folders.js';
import {
    agreedLines,
    askableFolder,
    gameFolderChoices as choicesFor,
    inputLocationFor,
    jobInputsFor,
} from './agreed-folders.js';
import { readableInputs } from './input-folders.js';
import { candidateFolders, judgeRunningFolder, type ProgramView } from './running-folder.js';
import {
    DATA_FOLDER_WORDS,
    DATA_REFUSED_WORDS,
    FOLDERS_DAMAGED,
    FOLDERS_UNWRITABLE,
    NOT_REMEMBERED_LONG_ID,
    NOT_THE_OFFER,
    RunningFolders,
    MAX_AGREED_PER_GAME,
} from './running-folders.js';
import { windowsPlaceProblem } from './windows-rule.js';

const owner = { pluginId: 'demo', paired: true };
const gameFolderChoices = (game: Game, pc: PcGameFolders) => choicesFor(game, pc, owner);
const foundFolder = (game: Game, pc: PcGameFolders) => gameFolderChoices(game, pc).found;

type Game = PluginManifest['games'][number];
/** The value, which must be there: `guardNotNull` for use in an expression. */
function present<T>(value: T | null | undefined, message: string): T {
    guardNotNull(value, message);
    return value;
}
const firstInput = (game: Game) => present(game.inputs?.[0], 'the game has no input');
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
            exePath: () => (asked.push('exe'), '/home/user/Apps/soh/soh'),
            environment: () => (asked.push('env'), env('HOME=/home/user', 'DATA=/home/user/x')),
        };
        expect(folders(candidateFolders(spy, undefined))).toEqual(['program:/home/user/Apps/soh']);
        expect(asked.sort()).toEqual(['env', 'exe']);
    });

    it('GAMEDIR-01: an AppImage counts only for a program inside the AppDir it mounted', () => {
        const appImage = env(
            'APPDIR=/tmp/.mount_sohAB',
            'APPIMAGE=/home/user/Apps/soh/soh.AppImage',
        );
        expect(
            folders(candidateFolders(view('/tmp/.mount_sohAB/usr/bin/soh', appImage), undefined)),
        ).toEqual(['appimage:/home/user/Apps/soh']);
        /* a game a launcher started inherits APPIMAGE, but its own file is elsewhere */
        expect(
            folders(candidateFolders(view('/home/user/Games/other/other', appImage), undefined)),
        ).toEqual(['program:/home/user/Games/other']);
    });

    it('GAMEDIR-01: the declared variable names one more folder; no other variable does', () => {
        const environment = env('SHIP_HOME=/home/user/data/soh', 'OTHER=/home/user/secret');
        const got = candidateFolders(view('/home/user/Apps/soh/soh', environment), 'SHIP_HOME');
        expect(folders(got)).toEqual([
            'program:/home/user/Apps/soh',
            'data-env:/home/user/data/soh',
        ]);
        expect(folders(candidateFolders(view('/a/b/c', environment), undefined))).toEqual([
            'program:/a/b',
        ]);
    });

    it.each([
        ['a relative value', 'SHIP_HOME=data'],
        ['a home shorthand', 'SHIP_HOME=~/data'],
        ['a variable reference', 'SHIP_HOME=$HOME/data'],
        ['a control character', 'SHIP_HOME=/home/user/da\nta'],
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
            candidateFolders(view('/home/user/Apps/soh/soh (deleted)'), undefined).candidates,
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

describe('what the review of #335 found, in the candidates (GAMEDIR-01, 14)', () => {
    it('GAMEDIR-01: an empty or root APPDIR holds no program, so the program is its own candidate', () => {
        for (const appDir of ['', '/', 'relative']) {
            const environment = env(
                `APPDIR=${appDir}`,
                'APPIMAGE=/home/user/Apps/soh/soh.AppImage',
            );
            expect(
                folders(
                    candidateFolders(view('/home/user/Games/other/other', environment), undefined),
                ),
            ).toEqual(['program:/home/user/Games/other']);
        }
    });

    it.each(['HOME', 'XDG_DATA_HOME', 'PATH', 'TMPDIR', 'API_TOKEN', 'APPDIR'])(
        'GAMEDIR-14: the PC never looks up %s, whatever a manifest declares',
        name => {
            const got = candidateFolders(view('/a/b/c', `${name}=/home/user/data`), name);
            expect(folders(got)).toEqual(['program:/a/b']);
        },
    );

    it('GAMEDIR-12: the log line for what the system will not say is the one the spec quotes', () => {
        const r = rig();
        const throwing: ProgramView = {
            exePath: () => {
                throw new Error('windows refuses');
            },
            environment: () => '',
        };
        const logged: string[] = [];
        new RunningFolders(
            configDir,
            l => logged.push(l),
            () => throwing,
        ).seen(r.game, 1);
        expect(logged).toEqual([
            "[folders] g: can't tell where the program's file is: windows refuses",
        ]);
        const spec = fs.readFileSync(
            path.join(import.meta.dirname, '../../../../docs/specs/game-folder.md'),
            'utf8',
        );
        expect(spec.replace(/\s+/g, ' ')).toContain(
            "[folders] <game id>: can't tell where the program's file is: <the OS's own reason>",
        );
    });
});

describe('what may be proposed (GAMEDIR-04, 05)', () => {
    it.each([
        ['/home/user', '/home/user/Games/soh', null],
        ['/home/user', '/home/user/soh', null],
        ['/home/user', '/home/user/Downloads', /Downloads/],
        ['/home/user', '/home/user/Downloads/soh', /Downloads/],
        ['/home/user', '/home/user/downloads', /downloads/],
        ['/home/user', '/home/user/.config/soh', /hidden/],
        ['/home/user', '/home/user/.local/share/soh', /hidden/],
        ['/home/user', '/home/user/.local/share/Steam/steamapps/common/G', null],
        ['/home/user', '/home/user/.config/x/steamapps/common/G', /hidden/],
        ['/home/user', '/usr/bin', /not a place/],
        ['/home/user', '/', /not a place/],
        ['/home/user', '/tmp/.mount_soh', /not a place/],
        ['/home/user', '/var/lib/x', /not a place/],
        ['/home/user', '/home', /not a place/],
        ['/home/user', `/${'home'}/other/soh`, /not a place/],
        ['/home/user', '/opt/soh', null],
        ['/home/user', '/mnt/disk', /whole disk/],
        ['/home/user', '/mnt/disk/games/soh', null],
        ['/home/user', `/mnt/disk/${'home'}/other`, /copy of a home/],
        ['/home/user', `/mnt/c/${'Users'}/me/Documents`, /copy of a home/],
        ['/home/user', '/media/user/SD', /whole disk/],
        ['/home/user', '/media/user/SD/games', null],
        ['/home/user', '/media/other/SD/games', /another account/],
        ['/home/user', '/run/media/user/SD', /whole disk/],
        ['/home/user', '/run/media/user/SD/Emulation/soh', null],
        ['/home/user', '/mnt/disk/bin/soh', /copy of a home or system/],
        ['/home/user', '/mnt/disk/sbin', /copy of a home or system/],
        ['/home/user', '/mnt/disk/lib/x', /copy of a home or system/],
        ['/home/user', '/mnt/disk/lib64', /copy of a home or system/],
        ['/home/user', '/mnt/disk/boot/x', /copy of a home or system/],
        ['/home/user', '/mnt/disk/Program Files/Soh', /copy of a home or system/],
        ['/home/user', '/mnt/disk/ProgramData/x', /copy of a home or system/],
        ['/home/user', '/media/user/SD/proc', /copy of a home or system/],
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

    it('GAMEDIR-04: user-dirs.dirs may name a nested folder or an absolute one', () => {
        fs.mkdirSync(path.join(home, '.config'));
        fs.writeFileSync(
            path.join(home, '.config', 'user-dirs.dirs'),
            [
                'XDG_VIDEOS_DIR="$HOME/Media/Filme"',
                'XDG_MUSIC_DIR="${HOME}/Media/Musik/"',
                'XDG_PICTURES_DIR="/mnt/disk/Bilder"',
                'XDG_DESKTOP_DIR="$HOME/"',
                '',
            ].join('\n'),
        );
        expect(posixPlaceProblem(`${home}/Media/Filme/soh`, home)).toMatch(/Filme/);
        expect(posixPlaceProblem(`${home}/media/musik`, home)).toMatch(/musik/i);
        expect(posixPlaceProblem('/mnt/disk/Bilder/soh', home)).toMatch(/Bilder/);
        /* the folder holding them is no personal folder, and a line set to $HOME turns one off */
        expect(posixPlaceProblem(`${home}/Media/Spiele`, home)).toBeNull();
        expect(posixPlaceProblem(`${home}/Games/soh`, home)).toBeNull();
    });

    it('GAMEDIR-04: a personal folder that is itself a link is refused where it leads', () => {
        fs.mkdirSync(path.join(home, 'Media', 'v'), { recursive: true });
        fs.symlinkSync(path.join(home, 'Media', 'v'), path.join(home, 'Videos'));
        expect(posixPlaceProblem(`${home}/Media/v/soh`, home)).toMatch(/Videos/);
        expect(posixPlaceProblem(`${home}/Media/other`, home)).toBeNull();
    });

    it.each([
        ['c:\\Program Files', /every program/],
        ['C:\\Program Files (x86)', /every program/],
        ['C:\\ProgramData', /every program/],
        ['C:\\Program Files\\Soh', null],
        ['D:\\Games\\Soh', null],
        ['C:\\Users\\other\\soh', /another account/],
        ['C:\\Users\\me\\soh', null],
        ['C:\\Users\\me\\.config\\soh', /hidden/],
        ['C:\\Users\\me\\Games\\.cache', /hidden/],
        ['C:\\Users\\other\\.config', /another account/],
    ])('GAMEDIR-05: on Windows %s', (folder, problem) => {
        const rule = `/${folder.replace(/\\/g, '/').toLowerCase()}`;
        expect(windowsPlaceProblem(rule, '/c:/users/me', {}) ?? '').toMatch(problem ?? /^$/);
    });
});

/* ---- on a disk: a game folder holding the files its plugin declares ---- */

const manifestOf = (
    files: string[],
    extra: Record<string, unknown> = {},
    more: Array<Record<string, unknown>> = [],
) =>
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
                inputs: [{ label: 'The game', folders: ['~/Games/g'], files, ...extra }, ...more],
            },
        ],
    });

const touch = (...files: string[]) => {
    for (const f of files) {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, 'x');
    }
};

function rig(
    files = ['oot.o2r'],
    extra: Record<string, unknown> = {},
    more: Array<Record<string, unknown>> = [],
) {
    const manifest = manifestOf(files, extra, more);
    const game = present(manifest.games[0], 'the manifest has no game');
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
        answer: (reply: { id: string; use: boolean }) => {
            const folders = pc();
            return running.answer(
                { pluginId: 'demo', game },
                reply,
                folders,
                askableFolder(game, folders),
            );
        },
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
        expect(r.answer({ id, use: true })).toBeNull();
        const [source] = gameFolderChoices(r.game, r.pc()).sources;
        expect(source).toMatchObject({ label: 'The game', shown: '~/Apps/soh' });
        expect(source?.folder).toMatch(/^@[0-9a-f]{16}$/);
        const read = readableInputs(
            present(source, 'no source offered').folder,
            firstInput(r.game),
            r.pc(),
        );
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
        expect(r.answer({ id: 'not-the-id', use: true })).toBe(NOT_THE_OFFER);
        expect(r.answer({ id: '/etc', use: true })).toBe(NOT_THE_OFFER);
        expect(fs.existsSync(path.join(configDir, 'game-folders.json'))).toBe(false);
        /* a path in a request is not a name for a folder either */
        const choices = gameFolderChoices(r.game, r.pc());
        expect(choices.sources).toEqual([]);
        expect(readableInputs(path.join(home, game), firstInput(r.game), r.pc())).toMatch(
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
        expect(r.answer({ id, use: true })).toBe(NOT_THE_OFFER);
    });

    it('GAMEDIR-08: "Not this one" is remembered, so it is not asked again', () => {
        const r = rig();
        touch(path.join(home, game, 'oot.o2r'));
        r.run(exe());
        const id = foundFolder(r.game, r.pc())!.id;
        expect(r.answer({ id, use: false })).toBeNull();
        r.run(exe());
        expect(foundFolder(r.game, r.pc())).toBeNull();
        expect(gameFolderChoices(r.game, r.pc()).sources).toEqual([]);
    });

    it('GAMEDIR-09: an agreed folder is judged again at each listing, and is said not offered with why', () => {
        const r = rig();
        touch(path.join(home, game, 'oot.o2r'));
        r.run(exe());
        r.answer({ id: foundFolder(r.game, r.pc())!.id, use: true });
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

    it('GAMEDIR-06, 09: a named subfolder that leads out of the folder keeps it from being offered, before and after a yes', () => {
        const r = rig(['oot.o2r', 'mods/*.o2r']);
        touch(path.join(home, game, 'oot.o2r'), path.join(home, 'elsewhere', 'a.o2r'));
        fs.symlinkSync(path.join(home, 'elsewhere'), path.join(home, game, 'mods'));
        r.run(exe());
        /* the folder is not asked about, and nothing in `mods` is listed to find that out */
        const before = gameFolderChoices(r.game, r.pc());
        expect(before.found).toBeNull();
        expect(before.unoffered[0]?.reason).toMatch(/mods leads outside/);
        /* an agreed folder whose subfolder turns into a link since is said not offered */
        fs.unlinkSync(path.join(home, game, 'mods'));
        fs.mkdirSync(path.join(home, game, 'mods'));
        r.run(exe());
        expect(r.answer({ id: foundFolder(r.game, r.pc())!.id, use: true })).toBeNull();
        expect(gameFolderChoices(r.game, r.pc()).sources).toHaveLength(1);
        fs.rmSync(path.join(home, game, 'mods'), { recursive: true });
        fs.symlinkSync(path.join(home, 'elsewhere'), path.join(home, game, 'mods'));
        const after = gameFolderChoices(r.game, r.pc());
        expect(after.sources).toEqual([]);
        expect(after.unoffered[0]?.reason).toMatch(/mods leads outside/);
    });

    it("GAMEDIR-06: a folder's subfolders are judged before any of its file names are listed", () => {
        const r = rig(['oot.o2r', 'mods/*.o2r']);
        const dir = path.join(home, game);
        touch(path.join(dir, 'oot.o2r'), path.join(home, 'elsewhere', 'a.o2r'));
        fs.symlinkSync(path.join(home, 'elsewhere'), path.join(dir, 'mods'));
        const listed: string[] = [];
        const real = fs.readdirSync;
        const spy = vi.spyOn(fs, 'readdirSync').mockImplementation(((p: fs.PathLike, o: never) => {
            listed.push(String(p));
            return real(p, o);
        }) as typeof fs.readdirSync);
        try {
            const verdict = askableFolder(r.game, r.pc())(dir);
            expect(verdict).toMatchObject({ refused: expect.stringMatching(/mods leads outside/) });
            expect(listed.filter(p => p.startsWith(dir))).toEqual([]);
            /* and the same for a folder agreed to earlier, whose subfolder has become a link */
            fs.mkdirSync(configDir, { recursive: true });
            fs.writeFileSync(
                path.join(configDir, 'game-folders.json'),
                JSON.stringify({
                    agreed: { 'demo/g': [dir] },
                    files: { 'demo/g': { [dir]: ['oot.o2r', 'mods/*.o2r'] } },
                    declined: {},
                }),
            );
            expect(
                inputLocationFor(r.game, r.pc().running?.aliasOf(dir) ?? '', r.pc(), 'demo'),
            ).toBeUndefined();
            expect(listed.filter(p => p.startsWith(dir))).toEqual([]);
        } finally {
            spy.mockRestore();
        }
    });

    it('GAMEDIR-10: a folder holding the files comes ahead of a manifest folder holding none', () => {
        const r = rig();
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        touch(path.join(home, game, 'oot.o2r'));
        expect(gameFolderChoices(r.game, r.pc()).sources.map(s => s.folder)).toEqual(['~/Games/g']);
        r.run(exe());
        r.answer({ id: foundFolder(r.game, r.pc())!.id, use: true });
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
            r.answer({ id: foundFolder(r.game, r.pc())!.id, use: true });
        }
        expect(r.running.agreed('demo', 'g')).toEqual(dirs.slice(1));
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
        expect(r.answer({ id: 'x', use: true })).toBe(NOT_THE_OFFER);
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
        expect(r.answer({ id, use: true })).toBe(FOLDERS_UNWRITABLE);
        expect(r.running.agreed('demo', 'g')).toEqual([]);
    });

    it('GAMEDIR-11: a yes for a plugin with a very long id is refused, and the record stays readable', () => {
        const r = rig();
        touch(path.join(home, game, 'oot.o2r'));
        r.run(exe());
        const folders = r.pc();
        const scope = { pluginId: 'p'.repeat(250), game: r.game };
        const id = foundFolder(r.game, folders)!.id;
        const ask = askableFolder(r.game, folders);
        expect(r.running.answer(scope, { id, use: true }, folders, ask)).toBe(
            NOT_REMEMBERED_LONG_ID,
        );
        expect(fs.existsSync(path.join(configDir, 'game-folders.json'))).toBe(false);
        expect(r.running.problem()).toBeNull();
        /* an ordinary plugin's yes is kept, and a plugin can still be removed */
        expect(r.answer({ id, use: true })).toBeNull();
        expect(() => r.running.forgetPlugin('other')).not.toThrow();
        expect(r.running.problem()).toBeNull();
        expect(r.running.agreed('demo', 'g')).toEqual([path.join(home, game)]);
    });
});

describe('what the review of #335 found, shown and agreed (GAMEDIR-01..10, 15, 18)', () => {
    const rel = path.join('Apps', 'soh');
    const dir = () => path.join(home, rel);
    const exe = () => path.join(dir(), 'soh');
    const offeredId = (r: ReturnType<typeof rig>) => foundFolder(r.game, r.pc())!.id;

    it('GAMEDIR-01: every candidate is kept and the first that passes is offered: a program in /usr/bin with its data named by the variable', () => {
        const r = rig();
        const data = path.join(home, 'Apps', 'data');
        touch(path.join(data, 'oot.o2r'));
        r.run('/usr/bin/soh', env(`SHIP_HOME=${data}`));
        expect(foundFolder(r.game, r.pc())).toMatchObject({ folder: '~/Apps/data' });
        expect(r.answer({ id: offeredId(r), use: true })).toBeNull();
        expect(r.running.agreed('demo', 'g')).toEqual([data]);
    });

    it('GAMEDIR-09: a refused candidate is said beside the later one that is offered', () => {
        const r = rig();
        const data = path.join(home, 'Apps', 'data');
        touch(path.join(data, 'oot.o2r'));
        /* a manifest folder that exists, so the refusal isn't said only for want of anything else */
        fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
        r.run('/usr/bin/soh', env(`SHIP_HOME=${data}`));
        const listed = gameFolderChoices(r.game, r.pc());
        expect(listed.sources).toHaveLength(1);
        expect(listed.found).toMatchObject({ folder: '~/Apps/data' });
        expect(listed.unoffered).toContainEqual({
            folder: '…/bin',
            reason: expect.stringMatching(/not a place/),
        });
    });

    it("GAMEDIR-09: a refused found folder isn't said while the game's own folders work and nothing is offered", () => {
        const r = rig();
        touch(path.join(home, 'Games', 'g', 'oot.o2r'));
        r.run('/usr/bin/soh');
        const listed = gameFolderChoices(r.game, r.pc());
        expect(listed.sources.map(s => s.folder)).toEqual(['~/Games/g']);
        expect(listed.found).toBeNull();
        expect(listed.unoffered).toEqual([]);
        expect(r.log.join('\n')).toContain('not offered /usr/bin');
    });

    it('GAMEDIR-01: the next candidate is offered when the first holds no declared file', () => {
        const r = rig();
        touch(path.join(dir(), 'readme.txt'), path.join(home, 'Apps', 'data', 'oot.o2r'));
        r.run(exe(), env(`SHIP_HOME=${path.join(home, 'Apps', 'data')}`));
        expect(foundFolder(r.game, r.pc())).toMatchObject({ folder: '~/Apps/data' });
    });

    it('GAMEDIR-06: Steam/ssfn*1 never reaches a Steam login file: a Steam install beside the game is refused as it is on its own', () => {
        const r = rig(['oot.o2r', 'Steam/ssfn*1']);
        touch(path.join(dir(), 'oot.o2r'));
        r.run(exe());
        expect(r.answer({ id: offeredId(r), use: true })).toBeNull();
        /* a Steam install appears beside the game after the yes */
        touch(
            path.join(dir(), 'Steam', 'config', 'loginusers.vdf'),
            path.join(dir(), 'Steam', 'ssfn123451'),
        );
        const listed = gameFolderChoices(r.game, r.pc());
        expect(listed.sources).toEqual([]);
        expect(listed.unoffered[0]?.reason).toMatch(/Steam/);
        /* and the folder is not asked about in the first place */
        const fresh = rig(['oot.o2r', 'Steam/ssfn*1']);
        fresh.run(exe());
        expect(foundFolder(fresh.game, fresh.pc())).toBeNull();
        expect(gameFolderChoices(fresh.game, fresh.pc()).unoffered[0]?.reason).toMatch(/Steam/);
    });

    it('GAMEDIR-06: a `*` folder holding a Steam install is left out of a build, the others are read', () => {
        const r = rig(['oot.o2r', '*/ssfn*1']);
        touch(path.join(dir(), 'oot.o2r'));
        r.run(exe());
        expect(r.answer({ id: offeredId(r), use: true })).toBeNull();
        touch(
            path.join(dir(), 'Steam', 'config', 'loginusers.vdf'),
            path.join(dir(), 'Steam', 'ssfn123451'),
            path.join(dir(), 'Other', 'ssfnabc1'),
        );
        const [source] = gameFolderChoices(r.game, r.pc()).sources;
        const read = readableInputs(
            present(source, 'no source offered').folder,
            firstInput(r.game),
            r.pc(),
        );
        expect(typeof read).not.toBe('string');
        expect(typeof read !== 'string' && read.inputs.map(f => path.relative(dir(), f))).toEqual([
            path.join('Other', 'ssfnabc1'),
            'oot.o2r',
        ]);
    });

    it("GAMEDIR-15: an agreement is a plugin's: another plugin claiming the game is given nothing", () => {
        const r = rig();
        touch(path.join(dir(), 'oot.o2r'));
        r.run(exe());
        expect(r.answer({ id: offeredId(r), use: true })).toBeNull();
        const other = { pluginId: 'other', paired: true };
        expect(r.running.agreed('other', 'g')).toEqual([]);
        const theirs = choicesFor(r.game, r.pc(), other);
        expect(theirs.sources).toEqual([]);
        /* a build through the other plugin is not offered the folder either */
        const alias = present(
            gameFolderChoices(r.game, r.pc()).sources[0],
            'no source offered',
        ).folder;
        expect(jobInputsFor(r.game, alias, r.pc(), 'other')).toMatch(/not offered/);
        expect(typeof jobInputsFor(r.game, alias, r.pc(), 'demo')).not.toBe('string');
    });

    it('names an agreed folder by a salted hash, so a guessed path cannot be confirmed (GAMEDIR-30)', () => {
        const r = rig();
        const guess = '/home/user/Games/guess';
        const plain = `@${crypto.createHash('sha256').update(guess).digest('hex').slice(0, 16)}`;
        const a = r.running.aliasOf(guess);
        expect(a).toMatch(/^@[0-9a-f]{16}$/);
        expect(a).not.toBe(plain);
        expect(r.running.aliasOf(guess)).toBe(a);
        const again = rig();
        expect(again.running.aliasOf(guess)).not.toBe(a);
    });

    it('an alias from an earlier run of the daemon resolves to nothing and is not offered (GAMEDIR-30)', () => {
        const r = rig();
        touch(path.join(dir(), 'oot.o2r'));
        r.run(exe());
        expect(r.answer({ id: offeredId(r), use: true })).toBeNull();
        const alias = present(
            gameFolderChoices(r.game, r.pc()).sources[0],
            'no source offered',
        ).folder;
        expect(r.running.resolve(alias)).toBe(dir());
        /* the daemon starts again: same record on disk, a new secret */
        const later = new RunningFolders(
            configDir,
            () => {},
            () => view('/nowhere/none'),
        );
        expect(later.agreed('demo', 'g')).toEqual([dir()]);
        expect(later.aliasOf(dir())).not.toBe(alias);
        expect(later.resolve(alias)).toBeNull();
        const pcLater = gameFolderRoots(home, () => {}, undefined, later);
        expect(jobInputsFor(r.game, alias, pcLater, 'demo')).toMatch(/not offered/);
        /* its own new alias for the same folder is offered */
        const fresh = present(
            gameFolderChoices(r.game, pcLater).sources[0],
            'no source offered',
        ).folder;
        expect(fresh).toBe(later.aliasOf(dir()));
        expect(typeof jobInputsFor(r.game, fresh, pcLater, 'demo')).not.toBe('string');
    });

    it("GAMEDIR-15: forgetting a plugin forgets what was agreed to and declined for it, no other plugin's", () => {
        const r = rig();
        touch(path.join(dir(), 'oot.o2r'), path.join(home, 'Apps', 'two', 'oot.o2r'));
        r.run(exe());
        expect(r.answer({ id: offeredId(r), use: true })).toBeNull();
        r.run(path.join(home, 'Apps', 'two', 'soh'));
        const folders2 = r.pc();
        expect(
            r.running.answer(
                { pluginId: 'other', game: r.game },
                { id: foundFolder(r.game, folders2)!.id, use: true },
                folders2,
                askableFolder(r.game, folders2),
            ),
        ).toBeNull();
        r.running.forgetPlugin('demo');
        expect(r.running.agreed('demo', 'g')).toEqual([]);
        expect(r.running.agreed('other', 'g')).toEqual([path.join(home, 'Apps', 'two')]);
        /* a damaged record changes nothing and says so, like the grants' */
        fs.writeFileSync(path.join(configDir, 'game-folders.json'), '{not json');
        expect(() => r.running.forgetPlugin('other')).toThrow(FOLDERS_DAMAGED);
    });

    it('GAMEDIR-15: the file grants forget the folders with them, and the file review names the agreed folders', () => {
        const r = rig();
        touch(path.join(dir(), 'oot.o2r'));
        r.run(exe());
        expect(r.answer({ id: offeredId(r), use: true })).toBeNull();
        const grants = new FileGrants(
            path.join(home, 'grants'),
            () => {},
            id => r.running.forgetPlugin(id),
        );
        grants.acceptAll(r.manifest);
        const lines = (paired: boolean) =>
            agreedLines(grants.view(r.manifest), r.manifest, r.pc(), { paired }).lines;
        expect(lines(true)).toContainEqual({ folder: '~/Apps/soh', files: 'oot.o2r' });
        expect(JSON.stringify(lines(false))).not.toContain('Apps');
        expect(lines(false)).toContainEqual({ folder: 'soh', files: 'oot.o2r' });
        grants.forget('demo');
        expect(r.running.agreed('demo', 'g')).toEqual([]);
        expect(lines(true).map(l => l.folder)).not.toContain('~/Apps/soh');
    });

    it('FIRSTRUN-90: the found folder carries the line of the files an agreement then adds, word for word', () => {
        const r = rig();
        touch(path.join(home, 'Apps', 'soh', 'oot.o2r'));
        r.run(path.join(home, 'Apps', 'soh', 'soh'));
        const offered = present(foundFolder(r.game, r.pc()), 'no folder found');
        expect(offered.lines).toEqual([{ folder: '~/Apps/soh', files: 'oot.o2r' }]);
        expect(offered.places).toEqual([
            {
                folder: r.running.aliasOf(path.join(home, 'Apps', 'soh')),
                shown: '~/Apps/soh',
                sub: null,
                files: ['oot.o2r'],
                here: true,
            },
        ]);
        expect(r.answer({ id: offered.id, use: true })).toBeNull();
        const grants = new FileGrants(
            path.join(home, 'grants'),
            () => {},
            () => {},
        );
        const added = agreedLines(grants.view(r.manifest), r.manifest, r.pc(), {
            paired: true,
        }).lines.filter(l => l.folder === offered.folder);
        expect(added).toEqual(offered.lines);
    });

    it('SETTINGS-620: a game with two locations, one with a subfolder, has one line under the found folder, each file said once', () => {
        const r = rig(['oot.z64', 'mm.z64'], {}, [
            {
                label: 'Mods',
                folders: ['~/Games/g'],
                files: ['mods/*.o2r', 'mods/*.otr', 'oot.z64'],
            },
        ]);
        touch(path.join(home, 'Apps', 'soh', 'oot.z64'));
        r.run(path.join(home, 'Apps', 'soh', 'soh'));
        const offered = present(foundFolder(r.game, r.pc()), 'no folder found');
        expect(offered.lines).toEqual([
            {
                folder: '~/Apps/soh',
                files: 'oot.z64, mm.z64; in its mods folder: every .o2r file, every .otr file',
            },
        ]);
        /* FILES-37: nothing is said of what is inside a folder still to be agreed to */
        expect(offered.places.map(p => [p.sub, p.files, p.here])).toEqual([
            [null, ['oot.z64', 'mm.z64'], true],
            ['mods', ['*.o2r', '*.otr'], undefined],
        ]);
    });

    it('GAMEDIR-08: a yes to a link that has been moved since it was shown records nothing', () => {
        const r = rig();
        touch(path.join(home, 'a', 'oot.o2r'), path.join(home, 'b', 'oot.o2r'));
        const link = path.join(home, 'link');
        fs.symlinkSync(path.join(home, 'a'), link);
        r.run(path.join(link, 'soh'));
        const shownFirst = foundFolder(r.game, r.pc())!;
        expect(shownFirst.folder).toBe('~/a');
        fs.unlinkSync(link);
        fs.symlinkSync(path.join(home, 'b'), link);
        expect(r.answer({ id: shownFirst.id, use: true })).toBe(NOT_THE_OFFER);
        expect(fs.existsSync(path.join(configDir, 'game-folders.json'))).toBe(false);
        const now = foundFolder(r.game, r.pc())!;
        expect(now.folder).toBe('~/b');
        expect(now.id).not.toBe(shownFirst.id);
        expect(r.answer({ id: now.id, use: true })).toBeNull();
        expect(r.running.agreed('demo', 'g')).toEqual([path.join(home, 'b')]);
    });

    it("GAMEDIR-04: GameSlate's own folder is judged with every other, so an agreed one is refused too", () => {
        const r = rig();
        const own = judgeRunningFolder(path.join(configDir, 'x'), r.pc());
        expect(own.kind === 'refused' && own.reason).toMatch(/GameSlate/);
        expect(judgeRunningFolder(path.dirname(configDir), r.pc()).kind).toBe('refused');
        touch(path.join(configDir, 'sub', 'oot.o2r'));
        fs.writeFileSync(
            path.join(configDir, 'game-folders.json'),
            JSON.stringify({ agreed: { 'demo/g': [path.join(configDir, 'sub')] }, declined: {} }),
        );
        const listed = gameFolderChoices(r.game, r.pc());
        expect(listed.sources).toEqual([]);
        expect(listed.unoffered[0]?.reason).toMatch(/GameSlate/);
    });

    it('GAMEDIR-18: a found folder is forgotten when the game stops, and when a new run finds nothing', () => {
        const r = rig();
        touch(path.join(dir(), 'oot.o2r'));
        r.run(exe());
        expect(foundFolder(r.game, r.pc())).not.toBeNull();
        r.running.gone('g');
        expect(foundFolder(r.game, r.pc())).toBeNull();
        r.run(exe());
        expect(foundFolder(r.game, r.pc())).not.toBeNull();
        /* a run whose program the system won't tell */
        r.run('/proc/gone (deleted)');
        expect(foundFolder(r.game, r.pc())).toBeNull();
    });

    it('GAMEDIR-09, 11: a record that cannot be read is said in the cog, not only in the log', () => {
        const r = rig();
        touch(path.join(dir(), 'oot.o2r'));
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(path.join(configDir, 'game-folders.json'), '{not json');
        const listed = gameFolderChoices(r.game, r.pc());
        expect(listed.unoffered.map(u => u.reason)).toContain(FOLDERS_DAMAGED);
        expect(JSON.stringify(listed)).not.toContain(configDir);
    });

    it('GAMEDIR-09: a found folder the rule refuses is logged in full and said in the cog with why', () => {
        const r = rig();
        r.run('/usr/bin/soh');
        const listed = gameFolderChoices(r.game, r.pc());
        expect(listed.found).toBeNull();
        expect(listed.unoffered).toContainEqual({
            folder: '…/bin',
            reason: expect.stringMatching(/not a place/),
        });
        gameFolderChoices(r.game, r.pc());
        const lines = r.log.filter(l => l.includes('/usr/bin'));
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/\[folders\] g: not offered \/usr\/bin: .*not a place/);
    });

    it.each([
        ['a place the rule refuses', '/usr/bin/secret-token-value'],
        ['a folder that is not there', '/opt/vanished/secret-token-value'],
        ['a file, not a folder', ''],
    ])(
        'GAMEDIR-19: a folder the data variable names is never named in its refusal: %s',
        (_name, given) => {
            const r = rig();
            const value = given === '' ? path.join(home, 'secret-token-value') : given;
            if (given === '') touch(value);
            r.run('/usr/bin/soh', env(`SHIP_HOME=${value}`));
            const listed = gameFolderChoices(r.game, r.pc());
            expect(listed.found).toBeNull();
            const dataLine = listed.unoffered.filter(u => u.folder === DATA_FOLDER_WORDS);
            expect(dataLine).toHaveLength(1);
            expect(dataLine[0]?.reason).toBe(DATA_REFUSED_WORDS);
            const said = r.log.join('\n');
            expect(JSON.stringify(listed)).not.toMatch(/secret|token|vanished/);
            expect(said).not.toMatch(/secret|token|vanished/);
            /* the program's own folder is still logged in full */
            expect(said).toContain('not offered /usr/bin:');
            expect(said).toContain(`not offered ${DATA_FOLDER_WORDS}: ${DATA_REFUSED_WORDS}`);
        },
    );

    it('GAMEDIR-10: a folder the manifest already offers is not asked about, and an agreed one is listed once', () => {
        const r = rig();
        touch(path.join(home, 'Games', 'g', 'oot.o2r'));
        r.run(path.join(home, 'Games', 'g', 'soh'));
        expect(foundFolder(r.game, r.pc())).toBeNull();
        /* agreed earlier (a record from before the manifest named it), it is listed once */
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(
            path.join(configDir, 'game-folders.json'),
            JSON.stringify({ agreed: { 'demo/g': [path.join(home, 'Games', 'g')] }, declined: {} }),
        );
        expect(gameFolderChoices(r.game, r.pc()).sources.map(s => s.folder)).toEqual(['~/Games/g']);
    });
});

/* ---- through the plugin control: the route, the cog's listing, a build ---- */

const answer = (c: PluginControl, gameId: string, id: string, use: boolean) =>
    foundFolderPosts(c)['/api/plugins/game-folder']?.({ gameId, id, use });

/* a paired screen's listing without `home`, its one field that names the home folder (FILES-38): no
 * folder's own name holds it */
const foldersSaid = (c: PluginControl) => {
    const { home: _home, ...rest } = c.listing(true);
    return JSON.stringify(rest);
};

describe('the plugin control (GAMEDIR-07, 08, 10)', () => {
    it("GAMEDIR-12: the process view is the OS layer's, so the folder search names no OS", () => {
        const src = fs.readFileSync(path.join(import.meta.dirname, 'running-folder.ts'), 'utf8');
        expect(src).not.toMatch(/process\.platform|'win32'|\/proc\//);
    });

    function controlWith(r: ReturnType<typeof rig>, consent?: ConsentDesk) {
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
            ...(consent ? { consent } : {}),
        });
        return { c, started };
    }

    it("GAMEDIR-15: the daemon wires its file grants to forget a removed plugin's agreed folders", () => {
        const r = rig();
        touch(path.join(home, 'Apps', 'soh', 'oot.o2r'));
        const { c } = controlWith(r);
        r.run(path.join(home, 'Apps', 'soh', 'soh'));
        expect(r.answer({ id: foundFolder(r.game, r.pc())!.id, use: true })).toBeNull();
        const forgotten: string[] = [];
        const grants = fileGrantsForgettingFolders(
            path.join(home, 'grants2'),
            () => {},
            () => c,
            { forgetPlugin: id => void forgotten.push(id) },
        );
        grants.acceptAll(r.manifest);
        grants.forget('demo');
        expect(r.running.agreed('demo', 'g')).toEqual([]);
        /* and the player's Allow to read its games is forgotten with them (SETTINGS-125) */
        expect(forgotten).toEqual(['demo']);
        /* and the daemon's entry point builds its grants through it */
        const cli = fs.readFileSync(path.join(import.meta.dirname, '../cli/cli.ts'), 'utf8');
        expect(cli).toContain(
            'fileGrantsForgettingFolders(paths.configDir, log, control, daemon.consent)',
        );
    });

    it('GAMEDIR-07, 08: the listing carries the found folder as shown; a yes through the route offers it; a build reads it', async () => {
        const r = rig();
        const dir = path.join(home, 'Apps', 'soh');
        touch(path.join(dir, 'oot.o2r'), path.join(dir, 'soh.cfg'));
        const { c, started } = controlWith(r);
        c.setFeature('demo', 'assets', true);
        seenProgram(c, { gameId: 'g', pid: 1 }, () => {});
        expect(c.listing(true).plugins[0]?.games[0]?.found).toBeNull();
        r.run(path.join(dir, 'soh'));
        seenProgram(c, { gameId: 'g', pid: 1 }, () => {});
        const found = c.listing(true).plugins[0]?.games[0]?.found;
        expect(found?.folder).toBe('~/Apps/soh');
        expect(foldersSaid(c)).not.toContain(home);
        expect(answer(c, 'g', 'wrong', true)).toBe(NOT_THE_OFFER);
        expect(answer(c, 'g', found!.id, true)).toBeNull();
        const [source] = c.listing(true).plugins[0]?.games[0]?.sources ?? [];
        expect(source?.shown).toBe('~/Apps/soh');
        expect(foldersSaid(c)).not.toContain(home);
        expect(c.startJob('g', present(source, 'no source offered').folder)).toBeNull();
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

    type Listing = ReturnType<PluginControl['listing']>;
    const fetchListing = (c: PluginControl, paired: boolean) => {
        const route = c
            .routes(() => paired)
            .find(r => r.method === 'GET' && r.path === '/api/plugins');
        return new Promise<Listing>(resolve =>
            route?.handle(
                {} as never,
                {
                    writeHead: () => {},
                    end: (b: string) => resolve(JSON.parse(b) as Listing),
                } as never,
                '',
            ),
        );
    };

    const listedGame = (listing: ReturnType<PluginControl['listing']>) =>
        present(listing.plugins[0]?.games[0], 'no game listed');

    it('GAMEDIR-16: GET /api/plugins leaves the found folder out for a device that is not paired, and names agreed ones by their last part', async () => {
        const r = rig();
        const dir = path.join(home, 'Apps', 'soh');
        touch(path.join(dir, 'oot.o2r'), path.join(home, 'Apps', 'two', 'oot.o2r'));
        const { c } = controlWith(r);
        c.setFeature('demo', 'assets', true);
        r.run(path.join(dir, 'soh'));
        const theGame = listedGame(await fetchListing(c, true));
        expect(theGame.found?.folder).toBe('~/Apps/soh');
        expect(answer(c, 'g', present(theGame.found, 'no folder found').id, true)).toBeNull();
        r.run(path.join(home, 'Apps', 'two', 'soh'));
        const paired = listedGame(await fetchListing(c, true));
        expect(paired.found?.folder).toBe('~/Apps/two');
        expect(paired.sources.map(s => s.shown)).toContain('~/Apps/soh');
        const stranger = await fetchListing(c, false);
        const strangerGame = listedGame(stranger);
        expect(strangerGame.found ?? null).toBeNull();
        expect(strangerGame.sources.map(s => s.shown)).toContain('soh');
        /* FILES-38: a paired screen is told what stands behind the ~, once; a stranger never */
        const told = await fetchListing(c, true);
        expect(told.home).toBe(home);
        expect(JSON.stringify(told).split(home)).toHaveLength(2);
        expect('home' in stranger).toBe(false);
        /* FILES-37: the agreed folder is among the game's places, by the name its switch has */
        expect(paired.places).toContainEqual({
            folder: paired.sources.find(s => s.shown === '~/Apps/soh')?.folder,
            shown: '~/Apps/soh',
            sub: null,
            files: ['oot.o2r'],
            here: true,
        });
        expect(strangerGame.places?.filter(p => 'here' in p)).toEqual([]);
        expect(JSON.stringify(stranger)).not.toContain('Apps');
        expect(JSON.stringify(stranger)).not.toContain(home);
        /* a listing asked for with no word on who asks is the stranger's */
        expect(listedGame(c.listing()).found ?? null).toBeNull();
    });

    it('FIRSTRUN-92: the found folder and its line are for the PC and a paired device; a stranger gets neither, nor a path', async () => {
        const r = rig();
        touch(path.join(home, 'Apps', 'soh', 'oot.o2r'));
        const { c } = controlWith(r);
        c.setFeature('demo', 'assets', true);
        r.run(path.join(home, 'Apps', 'soh', 'soh'));
        expect(listedGame(await fetchListing(c, true)).found?.lines).toEqual([
            { folder: '~/Apps/soh', files: 'oot.o2r' },
        ]);
        const stranger = await fetchListing(c, false);
        expect(listedGame(stranger).found ?? null).toBeNull();
        expect(JSON.stringify(stranger)).not.toContain('Apps');
        expect(JSON.stringify(stranger)).not.toContain(home);
    });

    it("GAMEDIR-17, 18: a plugin loaded or installed while the game runs is asked about its program at the desk's refresh, and the game stopping forgets it", () => {
        const r = rig();
        const dir = path.join(home, 'Apps', 'soh');
        touch(path.join(dir, 'oot.o2r'));
        const held: { control?: PluginControl } = {};
        const mine = () => {
            guardNotNull(held.control, 'the control is made first');
            return held.control;
        };
        const desk = new ConsentDesk({
            consents: new ReadingConsents(path.join(home, 'consents'), () => {}),
            blocks: new ReadingBlocks(path.join(home, 'consents'), () => {}),
            plugins: () => mine().manifests(),
            pc: () => mine().pcFolders(),
            exePathOf: () => ({ kind: 'gone' }),
            log: () => {},
            say: () => {},
            readable: () => {},
            unreadable: () => {},
            programSeen: (gameId, pid) => seenProgram(mine(), { gameId, pid }, () => {}),
            programGone: gameId => programGone(mine(), gameId),
        });
        const { c } = controlWith(r, desk);
        held.control = c;
        c.setFeature('demo', 'assets', true);
        const withPlugin = c.loadedPlugins();
        c.setLoaded({ ...withPlugin, plugins: [], assets: new Map() });
        r.run(path.join(dir, 'soh'));
        /* the wrapper attached while no plugin of the game was loaded */
        desk.attached({
            gameId: 'g',
            program: 'soh',
            pid: 7,
            buildId: null,
            started: 'through-gameslate',
        });
        c.setLoaded(withPlugin);
        expect(c.list(c.pcFolders(), true)[0]?.games[0]?.found?.folder).toBe('~/Apps/soh');
        desk.gameStopped('g');
        expect(c.list(c.pcFolders(), true)[0]?.games[0]?.found).toBeNull();
    });
});
