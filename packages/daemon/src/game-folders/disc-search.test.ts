import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { offDirs } from './switched-off.js';
import { discMessage, type PluginManifest } from '@gameslate/sdk';
import type { ConsoleImage, Platform } from '@gameslate/sources';
import type { PinnedSource } from '../config/build-pins.js';
import { cueProblem, DiscSearch, discPatterns, discStatusOf } from './disc-search.js';
import { gameFolderRoots, type PcGameFolders } from './game-folders.js';

/*
 * The disc found by itself (docs/specs/windows-installer.md, DISC-01..06), on a made-up home
 * folder: the folder rule is the real one (judged as on Linux; windows-folders.test.ts holds its
 * Windows form), the console a fake whose "discs" are files saying their build id.
 */

const BUILD = 'SLUS-00001.11111111';
const OTHER = 'SLUS-00002.22222222';
const THIRD = 'SLUS-00003.33333333';

type Game = PluginManifest['games'][number];

let home: string;
let identified: string[];

/* a disc's data track holds `DISC:<build id>`; a cue names its track as a PS1 cue does */
const fakeConsole: Platform = {
    id: 'fake',
    label: 'Fake console',
    identify: args => {
        const [file] = args;
        if (file === undefined) return null;
        identified.push(file);
        let track = file;
        if (file.endsWith('.cue')) {
            const m = /FILE\s+"([^"]+)"/.exec(fs.readFileSync(file, 'utf8'));
            if (!m?.[1]) return null;
            track = path.resolve(path.dirname(file), m[1]);
        }
        const text = fs.readFileSync(track, 'utf8');
        /* a disc of its kind it can't read: the platform says so, as the PS1 one does */
        if (text.startsWith('BAD')) throw new Error(`a Fake disc ${track} couldn't be read`);
        if (!text.startsWith('DISC:')) return null;
        const buildId = text.slice(5).trim();
        const serial = buildId.split('.')[0];
        return {
            buildId,
            path: track,
            unverifiedRevision: (verified: readonly string[]) =>
                verified.some(v => v.startsWith(`${serial}.`))
                    ? `${serial} (buildId ${buildId} not verified)`
                    : null,
        } as unknown as ConsoleImage;
    },
};

function game(id: string, folders: string[], extensions = ['.bin', '.cue', '.iso', '.img']): Game {
    return {
        id,
        title: `Title of ${id}`,
        inputs: [{ label: id, folders, extensions }],
    } as unknown as Game;
}

const reader = (gameId: string, builds = [BUILD]) =>
    ({ gameId, supportedBuildIds: new Map(builds.map(b => [b, {}])) }) as unknown as PinnedSource;

function write(rel: string, text: string): string {
    const file = path.join(home, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
}

function search(log: (line: string) => void = () => {}) {
    const pc = (): PcGameFolders => gameFolderRoots(home, () => {});
    const discs = new DiscSearch({
        platforms: [fakeConsole],
        log,
        switches: () => ({ off: [], held: () => false }),
    });
    return {
        pc,
        s: {
            look: (
                games: readonly Game[],
                plugins: readonly PinnedSource[],
                blocked: readonly PinnedSource[] = [],
            ) => discs.look(games, plugins, pc(), blocked),
        },
    };
}

beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-discs-')));
    identified = [];
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

describe('DISC-23, FILES-43, 44: a disc in a folder the player switched off', () => {
    const within = () => [game('g', ['~/Games/x', '~/Games/x/mods'])];
    const patterns = () => {
        const [g] = within();
        g!.inputs = [
            { label: 'a', folders: ['~/Games/x'], files: ['*.bin', '*/*.bin', 'mods/*.bin'] },
            { label: 'b', folders: ['~/Games/x/mods'], files: ['*.bin'] },
        ];
        return [g!];
    };
    const look = (
        over: { off?: string[]; held?: boolean; problem?: string },
        games: Game[] = patterns(),
        blocked: PinnedSource[] = [],
    ) => {
        const pc = gameFolderRoots(home, () => {});
        const { off = [], held = false, problem } = over;
        const discs = new DiscSearch({
            platforms: [fakeConsole],
            log: () => {},
            switches: () =>
                problem === undefined ? { off: offDirs(off, pc), held: () => held } : { problem },
        });
        const found = discs.look(games, [reader('g')], pc, blocked);
        return { found, says: discMessage(discStatusOf(found, pc)) };
    };

    it('DISC-23, FILES-43: is not opened through the folder around it, and is not said to be missing', () => {
        const file = write('Games/x/mods/M.bin', `DISC:${BUILD}`);
        expect(look({}).found).toMatchObject({ kind: 'found', disc: { file } });
        identified = [];
        const off = look({ off: ['~/Games/x/mods'] });
        expect(off.found).toMatchObject({ kind: 'none', switchedOff: ['~/Games/x/mods'] });
        expect(identified).toEqual([]);
        expect(off.says).toBe(
            "GameSlate didn't find a game disc. Put your disc's files in ~/Games/x, and it finds it by itself. It didn't look in folders switched off in Permissions: ~/Games/x/mods.",
        );
    });

    it('DISC-23, FILES-44: a folder with its own switch on is searched though the one around it is off', () => {
        const file = write('Games/x/mods/M.bin', `DISC:${BUILD}`);
        write('Games/x/O.bin', `DISC:${OTHER}`);
        const { found } = look({ off: ['~/Games/x'] });
        expect(found).toMatchObject({ kind: 'found', disc: { file } });
        expect(identified).toEqual([file]);
    });

    it('DISC-23: with every folder off, or the game’s maps held, it says it did not look there', () => {
        write('Games/x/A.bin', `DISC:${BUILD}`);
        const only = [game('g', ['~/Games/x', '~/Games/gone'])];
        for (const over of [{ off: ['~/Games/x', '~/Games/gone'] }, { held: true }]) {
            const { says } = look(over, only);
            expect(says).toBe(
                "GameSlate didn't look for a game disc in folders switched off in Permissions: ~/Games/x.",
            );
        }
        expect(identified).toEqual([]);
        /* a blocked game's look, which would find nothing either, never takes its place */
        const other = [...only, game('b', ['~/Games/Other'])];
        fs.mkdirSync(path.join(home, 'Games/Other'));
        expect(
            look({ off: ['~/Games/x', '~/Games/gone'] }, other, [reader('b', [OTHER])]).says,
        ).toContain('~/Games/x.');
    });

    it('DISC-23, SETTINGS-78: nothing is searched while the switches can’t be read', () => {
        write('Games/x/A.bin', `DISC:${BUILD}`);
        expect(look({ problem: 'Damaged.' }).says).toBe('Damaged.');
        expect(identified).toEqual([]);
    });
});

describe('the disc search', () => {
    describe('SETTINGS-75: with a game blocked', () => {
        const games = [game('g', ['~/Games/PSX']), game('b', ['~/Games/Other'])];
        const allowed = [reader('g')];
        const blocked = [reader('b', [OTHER])];
        const blockedDisc = () => write('Games/Other/B.bin', `DISC:${OTHER}`);

        it('DISC-02, SETTINGS-75: a blocked game’s disc beside an allowed one leaves the allowed game’s found', () => {
            const file = write('Games/PSX/Game.bin', `DISC:${BUILD}`);
            blockedDisc();
            const look = search().s.look(games, allowed, blocked);
            expect(look).toMatchObject({ kind: 'found', disc: { file, gameId: 'g' } });
        });

        it('SETTINGS-75: alone, the blocked game’s disc is found, so it isn’t said to be missing', () => {
            blockedDisc();
            const look = search().s.look(games, allowed, blocked);
            expect(look).toMatchObject({ kind: 'found', disc: { gameId: 'b' } });
        });

        it('DISC-22: two discs of two blocked games are not "more than one disc": one is given, so the reader says why it isn’t read', () => {
            blockedDisc();
            write('Games/Third/C.bin', `DISC:${THIRD}`);
            const two = [...games, game('c', ['~/Games/Third'])];
            const look = search().s.look(two, allowed, [...blocked, reader('c', [THIRD])]);
            expect(look.kind).toBe('found');
        });

        it('DISC-22: two discs of two allowed games are still more than one', () => {
            write('Games/PSX/Game.bin', `DISC:${BUILD}`);
            write('Games/Other/B.bin', `DISC:${OTHER}`);
            const look = search().s.look(games, [reader('g'), reader('b', [OTHER])], []);
            expect(look.kind).toBe('several');
        });

        it('DISC-03: with no disc at all, the folders named are the allowed games’; with every game blocked, the blocked ones’', () => {
            fs.mkdirSync(path.join(home, 'Games/PSX'), { recursive: true });
            fs.mkdirSync(path.join(home, 'Games/Other'), { recursive: true });
            const { s } = search();
            expect(s.look(games, allowed, blocked)).toMatchObject({ folders: ['~/Games/PSX'] });
            expect(s.look(games, [], blocked)).toMatchObject({ folders: ['~/Games/Other'] });
        });

        it('DISC-05: a file that can’t be read is logged once, whichever search meets it', () => {
            write('Games/PSX/Bad.bin', 'BAD');
            write('Games/Other/Bad2.bin', 'BAD');
            const lines: string[] = [];
            const { s } = search(line => lines.push(line));
            s.look(games, allowed, blocked);
            s.look(games, allowed, blocked);
            expect(lines).toHaveLength(2);
        });
    });

    it('DISC-01, 02: finds the one disc a loaded plugin reads, by its cue, in a declared game folder', () => {
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        const cue = write('Games/PSX/Game.cue', 'FILE "Game.bin" BINARY\n');
        /* not this game's build, not a declared type, not a declared folder */
        write('Games/PSX/Other.bin', `DISC:${OTHER}`);
        write('Games/PSX/Notes.txt', `DISC:${BUILD}`);
        write('ROMs/psx/Copy.bin', `DISC:${BUILD}`);
        const { s, pc } = search();
        const look = s.look([game('g', ['~/Games/PSX'])], [reader('g')]);
        expect(look).toEqual({
            kind: 'found',
            disc: {
                file: cue,
                track: path.join(home, 'Games/PSX/Game.bin'),
                gameId: 'g',
                title: 'Title of g',
                folder: path.join(home, 'Games/PSX'),
            },
        });
        expect(identified).not.toContain(path.join(home, 'Games/PSX/Notes.txt'));
        expect(discMessage(discStatusOf(look, pc()))).toBe(
            'Game disc: Title of g (Game.cue in ~/Games/PSX)',
        );
    });

    it("DISC-01: a game no loaded plugin reads isn't searched, nor a folder the rule refuses", () => {
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        write('.ssh/Game.bin', `DISC:${BUILD}`);
        const { s } = search();
        expect(s.look([game('g', ['~/Games/PSX'])], [reader('h')]).kind).toBe('none');
        expect(s.look([game('g', ['~/.ssh'])], [reader('g')]).kind).toBe('none');
        expect(identified).toEqual([]);
    });

    it("DISC-01: a playlist the plugin declares is never searched (its lines can name any path); a type's case doesn't matter", () => {
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        const cue = write('Games/PSX/Game.cue', 'FILE "Game.bin" BINARY\n');
        const m3u = write('Games/PSX/Game.m3u', `DISC:${BUILD}`);
        const { s } = search();
        const look = s.look([game('g', ['~/Games/PSX'], ['.m3u', '.CUE'])], [reader('g')]);
        expect(look).toMatchObject({ kind: 'found', disc: { file: cue } });
        expect(identified).not.toContain(m3u);
        expect(s.look([game('g', ['~/Games/PSX'], ['.m3u'])], [reader('g')]).kind).toBe('none');
        expect(identified).not.toContain(m3u);
    });

    it('DISC-01: a file is identified once while it stays the same, not at every search', () => {
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        const { s } = search();
        s.look([game('g', ['~/Games/PSX'])], [reader('g')]);
        s.look([game('g', ['~/Games/PSX'])], [reader('g')]);
        expect(identified).toHaveLength(1);
    });

    it('DISC-03: none found names where to put it, folders there first, a dot folder last', () => {
        fs.mkdirSync(path.join(home, 'ROMs/psx'), { recursive: true });
        const { s, pc } = search();
        const look = s.look(
            [game('g', ['~/.local/share/chimera/content/ps1', '~/Games/PSX', '~/ROMs/psx'])],
            [reader('g')],
        );
        expect(look).toEqual({
            kind: 'none',
            folders: ['~/ROMs/psx', '~/Games/PSX', '~/.local/share/chimera/content/ps1'],
            notRead: [],
        });
        expect(discMessage(discStatusOf(look, pc()))).toBe(
            "GameSlate didn't find a game disc. Put your disc's files in ~/ROMs/psx, or ~/Games/PSX, or ~/.local/share/chimera/content/ps1, and it finds it by itself.",
        );
    });

    it('DISC-03: more than one found names them, and reads neither', () => {
        write('Games/PSX/A.bin', `DISC:${BUILD}`);
        write('Games/PSX/B.bin', `DISC:${OTHER}`);
        const { s, pc } = search();
        const look = s.look([game('g', ['~/Games/PSX'])], [reader('g', [BUILD, OTHER])]);
        expect(look).toEqual({ kind: 'several', files: ['A.bin', 'B.bin'] });
        expect(discMessage(discStatusOf(look, pc()))).toBe(
            'GameSlate found more than one game disc: A.bin, B.bin. Keep one in the game folders.',
        );
    });

    it('DISC-05: what screens see is a file name and a ~/ folder, never a full path', () => {
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        const { s, pc } = search();
        const status = discStatusOf(s.look([game('g', ['~/Games/PSX'])], [reader('g')]), pc());
        expect(JSON.stringify(status)).not.toContain(home);
    });
});

describe("a found cue's tracks (DISC-06)", () => {
    it.each([
        ['a share', '\\\\host\\share\\x.bin'],
        ['a device path', '\\\\?\\C:\\x.bin'],
        ['a drive path', 'C:\\Games\\x.bin'],
        ['a drive-relative path', 'C:x.bin'],
        ['a rooted path', '/etc/x.bin'],
        ['a parent folder', '..\\x.bin'],
        ['a parent folder further in', 'sub/../../x.bin'],
        ['a stream', 'x.bin:hidden'],
    ])('%s is refused, logged, and never opened', (_what, name) => {
        write('Games/PSX/Game.cue', `FILE "Game.bin" BINARY\nFILE "${name}" BINARY\n`);
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        const log = vi.fn();
        const { s } = search(log);
        expect(s.look([game('g', ['~/Games/PSX'], ['.cue'])], [reader('g')]).kind).toBe('none');
        expect(identified).toEqual([]);
        expect(log.mock.calls.flat().join('\n')).toMatch(/Not a disc: .*Game\.cue: its track/);
    });

    it('an unquoted FILE line is held to the same rule as a quoted one', () => {
        const { pc } = search();
        fs.mkdirSync(path.join(home, 'Games/PSX'), { recursive: true });
        expect(
            cueProblem('FILE \\\\host\\s\\x.bin BINARY\n', path.join(home, 'Games/PSX'), pc()),
        ).toMatch(/isn't a file name beside it/);
    });

    it('a track that is a link leading out of the folder is refused', () => {
        write('Secret/x.bin', `DISC:${BUILD}`);
        write('Games/PSX/Game.cue', 'FILE "Game.bin" BINARY\n');
        fs.symlinkSync(path.join(home, 'Secret/x.bin'), path.join(home, 'Games/PSX/Game.bin'));
        const { s } = search();
        expect(s.look([game('g', ['~/Games/PSX'], ['.cue'])], [reader('g')]).kind).toBe('none');
        expect(identified).toEqual([]);
    });

    it('DISC-06: a cue naming its track in a subfolder is refused: a folder link on the way could lead anywhere', () => {
        write('Games/PSX/tracks/Game.bin', `DISC:${BUILD}`);
        write('Games/PSX/Game.cue', 'FILE "tracks/Game.bin" BINARY\n');
        const { s } = search();
        expect(s.look([game('g', ['~/Games/PSX'], ['.cue'])], [reader('g')]).kind).toBe('none');
        expect(identified).toEqual([]);
    });

    it("DISC-03: a disc it can't read is said by name, never taken for no disc, and tried again at the next search", () => {
        write('Games/PSX/Game.bin', 'BAD');
        const lines: string[] = [];
        const { s, pc } = search(line => lines.push(line));
        const games = [game('g', ['~/Games/PSX'])];
        const look = s.look(games, [reader('g')]);
        expect(look).toEqual({
            kind: 'none',
            folders: ['~/Games/PSX'],
            notRead: [{ name: 'Game.bin', why: 'unreadable' }],
        });
        expect(discMessage(discStatusOf(look, pc()))).toMatch(
            /It couldn't read Game\.bin: GameSlate\.log says why\.$/,
        );
        s.look(games, [reader('g')]);
        expect(identified).toHaveLength(2);
        /* said in the log once while it stays unreadable */
        expect(lines.filter(l => /couldn't be read/.test(l))).toHaveLength(1);
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        expect(s.look(games, [reader('g')]).kind).toBe('found');
    });

    it('DISC-03: another version of a game a plugin reads is named; another game stays quiet', () => {
        write('Games/PSX/Mine.bin', 'DISC:SLUS-00001.99999999');
        write('Games/PSX/Other.bin', 'DISC:SLUS-00777.11111111');
        const { s } = search();
        expect(s.look([game('g', ['~/Games/PSX'])], [reader('g')])).toMatchObject({
            kind: 'none',
            notRead: [{ name: 'Mine.bin', why: 'other-version' }],
        });
    });

    it("DISC-03: a game folder it can't list is said, not suggested as where to put the disc", () => {
        for (let i = 0; i <= 4096; i++) write(`Games/PSX/f${i}.bin`, 'x');
        const { s } = search();
        expect(s.look([game('g', ['~/Games/PSX'])], [reader('g')])).toEqual({
            kind: 'none',
            folders: [],
            notRead: [{ name: '~/Games/PSX', why: 'unreadable' }],
        });
    });

    it('DISC-02: a cue looked at before its track was copied in is a disc once the track is there', () => {
        const cue = write('Games/PSX/Game.cue', 'FILE "Game.bin" BINARY\n');
        const { s } = search();
        const games = [game('g', ['~/Games/PSX'], ['.cue'])];
        expect(s.look(games, [reader('g')]).kind).toBe('none');
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        expect(s.look(games, [reader('g')])).toMatchObject({ kind: 'found', disc: { file: cue } });
    });
});

describe("the disc search when Windows can't say where the player's own files are", () => {
    it('FILES-16, FILES-19: searches nowhere, and says why in the log once', () => {
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        write('Games/PSX/Game.cue', 'FILE "Game.bin" BINARY\n');
        const lines: string[] = [];
        const discs = new DiscSearch({
            platforms: [fakeConsole],
            log: l => lines.push(l),
            switches: () => ({ off: [], held: () => false }),
        });
        const cantTell = { ...gameFolderRoots(home, () => {}), buildFoldersProblem: 'no answer' };
        const games = [game('g', ['~/Games/PSX'])];
        const look = discs.look(games, [reader('g')], cantTell);
        expect(look).toEqual({ kind: 'cant-tell', reason: 'no answer' });
        /* the screens say why, never "no game folder" */
        expect(discMessage(discStatusOf(look, cantTell))).toBe('no answer');
        discs.look(games, [reader('g')], cantTell);
        expect(identified).toEqual([]);
        expect(lines).toEqual(['Looking for a disc: no answer']);
        expect(
            discs.look(
                games,
                [reader('g')],
                gameFolderRoots(home, () => {}),
            ).kind,
        ).toBe('found');
    });
});

describe('the disc search with files', () => {
    it('FILES-16: looks only among the files a location declares', () => {
        write('Games/PSX/Top.bin', `DISC:${BUILD}`);
        write('Games/PSX/Top.cue', 'FILE "Top.bin" BINARY\n');
        write('Games/PSX/discs/Game.bin', `DISC:${BUILD}`);
        const cue = write('Games/PSX/discs/Game.cue', 'FILE "Game.bin" BINARY\n');
        const { s } = search();
        const declared = {
            id: 'g',
            title: 'Title of g',
            inputs: [{ label: 'g', folders: ['~/Games/PSX'], files: ['discs/*.cue', 'notes.txt'] }],
        } as unknown as Game;
        expect(s.look([declared], [reader('g')])).toMatchObject({
            kind: 'found',
            disc: { file: cue },
        });
    });

    it('FILES-16: a location declaring no disc type is not searched, nor named as a place for one', () => {
        fs.mkdirSync(path.join(home, 'Games', 'N64'), { recursive: true });
        write('Games/N64/Game.bin', `DISC:${BUILD}`);
        const { s } = search();
        const declared = {
            id: 'g',
            title: 'Title of g',
            inputs: [{ label: 'g', folders: ['~/Games/N64'], files: ['*.z64', '*.bin.txt'] }],
        } as unknown as Game;
        expect(s.look([declared], [reader('g')])).toEqual({
            kind: 'none',
            folders: [],
            notRead: [],
        });
        expect(identified).toEqual([]);
    });

    it('FILES-16: a name ending in * is searched, kept to the disc types', () => {
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        const cue = write('Games/PSX/Game.cue', 'FILE "Game.bin" BINARY\n');
        write('Games/PSX/Game.txt', `DISC:${OTHER}`);
        const { s } = search();
        const declared = {
            id: 'g',
            title: 'Title of g',
            inputs: [{ label: 'g', folders: ['~/Games/PSX'], files: ['Game*'] }],
        } as unknown as Game;
        expect(s.look([declared], [reader('g')])).toMatchObject({
            kind: 'found',
            disc: { file: cue },
        });
        expect(identified.some(f => f.endsWith('.txt'))).toBe(false);
    });
});

describe('discPatterns', () => {
    /* #38: the disc search looks only among the files a location declares */
    it('FILES-16: keeps the declared patterns a disc can be, and reads a bare * as each disc type', () => {
        expect(discPatterns(['*.bin', '*.CUE', 'game.iso', '*.z64', 'notes.txt'])).toEqual([
            '*.bin',
            '*.CUE',
            'game.iso',
        ]);
        expect(discPatterns(['*', 'discs/*'])).toEqual([
            '*.cue',
            '*.bin',
            '*.iso',
            '*.img',
            'discs/*.cue',
            'discs/*.bin',
            'discs/*.iso',
            'discs/*.img',
        ]);
        expect(discPatterns(['*.z64'])).toEqual([]);
        expect(discPatterns(['Game*', '*.*'])).toEqual(['Game*', '*.*']);
    });
});
