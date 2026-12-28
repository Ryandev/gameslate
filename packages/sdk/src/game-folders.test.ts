import { describe, expect, it } from 'vitest';
import {
    GAME_FOLDERS_IN_HOME,
    gameFolderProblem,
    judgeFolder,
    neverReadableIn,
    type GameFolderRoots,
} from './game-folders.js';

const home = '/home/user';
/* as the daemon gives them: real paths, and a library outside the home folder from the vdf */
const roots: GameFolderRoots = {
    home,
    folders: GAME_FOLDERS_IN_HOME.map(f => `${home}/${f}`),
    steamLibraries: [`${home}/.local/share/Steam`, '/mnt/ssd/SteamLibrary'],
    never: neverReadableIn(home),
};

describe('gameFolderProblem', () => {
    it.each([
        `${home}/.local/share/Steam/steamapps/common/Ultimate Doom/rerelease`,
        '/mnt/ssd/SteamLibrary/steamapps/common/Homefront_The_Revolution',
        `${home}/.local/share/chimera/content/n64`,
        /* Ship of Harkinian's AppImage keeps a new install here (SETTINGS-142) */
        `${home}/.local/share/soh`,
        `${home}/.local/share/soh/mods`,
        `${home}/Games`,
        `${home}/Games/ShipOfHarkinan`,
        `${home}/ROMs/n64`,
        `${home}/roms/n64`,
        `${home}/Emulation/roms/psx`,
        `${home}/retrodeck/roms/n64`,
        /* a game inside a prefix is fine: only its users and Steam folders are refused */
        `${home}/Games/lutris/prefix/drive_c/GOG Games/Quake`,
        `${home}/Games/p/drive_c/Games/Steam/steamapps/common/Doom`,
    ])('SETTINGS-40: allows the game folder %s', folder => {
        expect(gameFolderProblem(folder, roots)).toBeNull();
    });

    it.each([
        `${home}/Documents`,
        `${home}/.local/share/Steam/steamapps/common`,
        `${home}/.local/share/Steam/steamapps/compatdata/123`,
        '/mnt/ssd/SteamLibrary',
        `${home}/.var/app/com.example.Port/data`,
        `${home}/.config/retroarch`,
        '/etc',
        `${home}/Gamesx`,
        /* SETTINGS-142: that folder alone, nothing beside it under ~/.local/share */
        `${home}/.local/share/soh2`,
        `${home}/.local/share/sohx/mods`,
        `${home}/.local/share/applications`,
        `${home}/.local/share/Trash`,
        '/run/media/deck/SD/roms/n64',
    ])('SETTINGS-40: %s is elsewhere, no game folder', folder => {
        expect(judgeFolder(folder, roots)).toEqual({
            verdict: 'elsewhere',
            reason: expect.stringMatching(/not a game folder/),
        });
    });

    it.each([
        [home, /your whole home folder/],
        ['/home', /holds your home folder/],
        ['/', /holds your home folder/],
        [`${home}/.ssh`, /your SSH keys/],
        [`${home}/.ssh/id_ed25519`, /your SSH keys/],
        [`${home}/.gnupg`, /your GnuPG keys/],
        [`${home}/.local/share/keyrings`, /your keyrings/],
        [`${home}/.local`, /holds your keyrings/],
        [`${home}/.local/share/Steam`, /holds Steam's settings and logins/],
        [`${home}/.local/share/Steam/userdata/1234`, /Steam's settings and logins/],
        [`${home}/.local/share/Steam/config`, /Steam's settings and logins/],
        [`${home}/.steam`, /Steam's settings and logins/],
        [`${home}/.mozilla/firefox`, /a web browser's profile/],
        [`${home}/.config/google-chrome/Default`, /a web browser's profile/],
        [`${home}/.var/app/org.mozilla.firefox`, /a web browser's profile/],
        [`${home}/.config/gameslate`, /GameSlate's own/],
        [`${home}/.local/share/gameslate/local-assets`, /GameSlate's own/],
    ])('SETTINGS-41: refuses %s', (folder, problem) => {
        expect(judgeFolder(folder, roots)).toEqual({
            verdict: 'forbidden',
            reason: expect.stringMatching(problem),
        });
    });

    it.each([
        [`${home}/Games/lutris/prefix/drive_c/users`, /that's a Windows prefix's user folders/],
        [`${home}/Games/lutris/prefix/drive_c/users/steamuser/AppData`, /that's a Windows/],
        [`${home}/Games/lutris/prefix/drive_c`, /holds a Windows prefix's user folders/],
        [`${home}/Games/Heroic/Prefixes/x/drive_c/Program Files (x86)`, /holds a Windows Steam/],
        [
            `${home}/Games/Heroic/Prefixes/x/drive_c/Program Files (x86)/Steam`,
            /that's a Windows Steam/,
        ],
        [`${home}/ROMs/pfx/drive_c/Program Files/Steam/config`, /that's a Windows Steam/],
        /* review 2026-12-12: case-folding disks, and a Steam outside Program Files */
        [`${home}/Games/exfat/Drive_C/USERS`, /that's a Windows prefix's user folders/],
        [`${home}/Games/exfat/DRIVE_C/PROGRAM FILES (X86)/STEAM`, /that's a Windows Steam/],
        [`${home}/Games/p/drive_c/Games/Steam/config`, /that's a Windows Steam/],
        [`${home}/Games/p/drive_c/Games/Steam/userdata/1`, /that's a Windows Steam/],
        [`${home}/Games/p/drive_c/Games/Steam`, /holds a Windows Steam/],
        /* review 2026-12-12: not only the first Steam below drive_c */
        [`${home}/Games/p/drive_c/Steam/x/Steam/config`, /that's a Windows Steam/],
    ])('SETTINGS-41: refuses the Wine or Proton profile folder %s', (folder, problem) => {
        expect(judgeFolder(folder, roots)).toEqual({
            verdict: 'forbidden',
            reason: expect.stringMatching(problem),
        });
    });

    it.each([
        [`${home}/.local/share/Steam/config`, /Steam's settings and logins/],
        [`${home}/.ssh`, /your SSH keys/],
        [home, /your whole home folder/],
    ])('SETTINGS-41: refuses %s whatever the game folders hold', (folder, p) => {
        const wide = { ...roots, folders: [...roots.folders, '/', `${home}/.local/share/Steam`] };
        expect(gameFolderProblem(folder, wide)).toMatch(p);
    });

    /* review 2026-12-12: the never-readable places were compared as written, so Steam moved
     * into ~/Games by a link left its logins readable there */
    it('SETTINGS-41: refuses a never-readable place where a link put it, in a game folder', () => {
        const moved = {
            ...roots,
            never: [
                ...roots.never,
                { folder: `${home}/Games/Steam/userdata`, what: "Steam's settings and logins" },
            ],
        };
        expect(gameFolderProblem(`${home}/Games/Steam/userdata/1`, moved)).toMatch(/that's Steam/);
        expect(gameFolderProblem(`${home}/Games/Steam`, moved)).toMatch(/holds Steam/);
        expect(gameFolderProblem(`${home}/Games/Other`, moved)).toBeNull();
    });

    it.each([`${home}/Games/../.ssh`, `${home}/Games/./x`, `${home}//Games`, 'Games/x', ''])(
        'SETTINGS-42: refuses %s, which is not a resolved path',
        folder => {
            expect(gameFolderProblem(folder, roots)).toMatch(/a resolved path/);
        },
    );
});
