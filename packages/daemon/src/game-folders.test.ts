import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    gameFolderRoots,
    inputFolderProblem,
    realFolder,
    steamLibraryPaths,
} from './game-folders.js';

/* A home folder of its own per test, laid out as a ChimeraOS PC's: Steam, ROMs, keys. */
let home = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-home-')));
    for (const d of ['.ssh', '.local/share/Steam/steamapps/common/Doom', 'ROMs/n64', 'Games'])
        fs.mkdirSync(path.join(home, d), { recursive: true });
    fs.writeFileSync(path.join(home, '.ssh', 'id_ed25519'), 'secret');
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const at = (rel: string) => path.join(home, rel);
const link = (rel: string, target: string) => fs.symlinkSync(target, at(rel));

describe('realFolder', () => {
    it('SETTINGS-42: follows links, then `..` from where the link leads', () => {
        fs.mkdirSync(at('.ssh/inner'));
        link('Games/keys', at('.ssh/inner'));
        expect(realFolder(at('Games/keys'))).toBe(at('.ssh/inner'));
        /* the kernel's `..`: from the link's target, not lexically back to Games */
        /* joined by hand: path.join would drop `keys/..` before the link is followed */
        expect(realFolder(`${at('Games/keys')}/..`)).toBe(at('.ssh'));
        expect(realFolder(`${at('Games/keys')}/../id_ed25519`)).toBe(at('.ssh/id_ed25519'));
    });

    it('SETTINGS-42: resolves a relative link, a chain of links and a folder not made yet', () => {
        link('Games/a', '../ROMs');
        link('Games/b', at('Games/a'));
        expect(realFolder(at('Games/b/n64'))).toBe(at('ROMs/n64'));
        expect(realFolder(at('Games/b/n64/not-yet/x'))).toBe(at('ROMs/n64/not-yet/x'));
    });

    it('SETTINGS-42: follows a link to a folder that is missing to where it would lead', () => {
        link('Games/later', at('.ssh/not-yet'));
        expect(realFolder(at('Games/later'))).toBe(at('.ssh/not-yet'));
    });

    it('throws on a loop of links rather than guessing', () => {
        link('Games/x', at('Games/y'));
        link('Games/y', at('Games/x'));
        expect(() => realFolder(at('Games/x'))).toThrow(/links/);
    });
});

describe('steamLibraryPaths', () => {
    it("reads each library's path from libraryfolders.vdf, escapes undone", () => {
        const vdf = [
            '"libraryfolders"',
            '{',
            '\t"0"',
            '\t{',
            `\t\t"path"\t\t"${home}/.local/share/Steam"`,
            '\t\t"label"\t\t""',
            '\t\t"apps"\t\t{ "2280"\t\t"123" }',
            '\t}',
            '\t"1"',
            '\t{',
            '\t\t"path"\t\t"/run/media/deck/SD \\"card\\""',
            '\t}',
            '}',
        ].join('\n');
        expect(steamLibraryPaths(vdf)).toEqual([
            `${home}/.local/share/Steam`,
            '/run/media/deck/SD "card"',
        ]);
    });
});

describe('gameFolderRoots', () => {
    it("SETTINGS-40: adds the libraries Steam's vdf lists, links resolved", () => {
        const sd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sd-')));
        try {
            fs.writeFileSync(
                at('.local/share/Steam/steamapps/libraryfolders.vdf'),
                `"libraryfolders" { "0" { "path" "${home}/.local/share/Steam" } "1" { "path" "${sd}" } }`,
            );
            link('SteamLibrary', sd);
            const roots = gameFolderRoots(home);
            expect(roots.home).toBe(home);
            expect(roots.steamLibraries).toContain(sd);
            expect(roots.steamLibraries).toContain(at('.local/share/Steam'));
            expect(
                inputFolderProblem('~/SteamLibrary/steamapps/common/Doom', [], roots),
            ).toBeNull();
        } finally {
            fs.rmSync(sd, { recursive: true, force: true });
        }
    });

    it('SETTINGS-42: drops a game folder that leads to the home folder or a refused one', () => {
        fs.rmdirSync(at('Games'));
        link('Games', home);
        fs.rmSync(at('ROMs'), { recursive: true });
        link('ROMs', at('.ssh'));
        const roots = gameFolderRoots(home);
        expect(roots.folders).not.toContain(home);
        expect(roots.folders).not.toContain(at('.ssh'));
        expect(inputFolderProblem('~/Games/Documents', [], roots)).toMatch(/not a game folder/);
    });

    it('SETTINGS-40: a library is only one Steam lists', () => {
        fs.mkdirSync(at('Other/steamapps/common/Doom'), { recursive: true });
        const roots = gameFolderRoots(home);
        expect(inputFolderProblem('~/Other/steamapps/common/Doom', [], roots)).toMatch(
            /not a game folder/,
        );
    });
});

describe('inputFolderProblem', () => {
    it.each([
        '~/ROMs/n64',
        '~/.local/share/Steam/steamapps/common/Doom',
        '~/.steam/steam/steamapps/common/Doom',
        '~/retrodeck/roms/n64',
    ])('SETTINGS-40: allows %s', folder => {
        fs.mkdirSync(at('.steam'), { recursive: true });
        link('.steam/steam', at('.local/share/Steam'));
        expect(inputFolderProblem(folder, [], gameFolderRoots(home))).toBeNull();
    });

    it('SETTINGS-42, SETTINGS-43: refuses a game folder that is a link to ~/.ssh, saying so', () => {
        link('Games/keys', at('.ssh'));
        expect(inputFolderProblem('~/Games/keys', [], gameFolderRoots(home))).toBe(
            "asks to read ~/Games/keys, a link to ~/.ssh: that's your SSH keys",
        );
    });

    it('SETTINGS-42: refuses a named subfolder that leads out of the game folder', () => {
        link('ROMs/n64/mods', at('.ssh'));
        expect(inputFolderProblem('~/ROMs/n64', ['mods'], gameFolderRoots(home))).toBe(
            "asks to read ~/ROMs/n64/mods, a link to ~/.ssh: that's your SSH keys",
        );
    });

    it('SETTINGS-42: refuses a game folder linked to the home folder itself', () => {
        link('Games/all', home);
        expect(inputFolderProblem('~/Games/all', [], gameFolderRoots(home))).toBe(
            'asks to read ~/Games/all, a link to ~: your whole home folder',
        );
    });

    it('SETTINGS-41: refuses Steam settings and a bare home folder as written', () => {
        const roots = gameFolderRoots(home);
        expect(inputFolderProblem('~/.local/share/Steam/userdata', [], roots)).toBe(
            "asks to read ~/.local/share/Steam/userdata: that's Steam's settings and logins",
        );
        expect(inputFolderProblem('~', [], roots)).toMatch(/your whole home folder/);
    });
});
