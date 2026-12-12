import { describe, expect, it } from 'vitest';
import { GAME_FOLDERS_IN_HOME, gameFolderProblem, type GameFolderRoots } from './game-folders.js';

const home = '/home/user';
/* as the daemon gives them: real paths, a library outside the home folder from the vdf, and a
 * folder the player chose */
const roots: GameFolderRoots = {
    home,
    folders: [...GAME_FOLDERS_IN_HOME.map(f => `${home}/${f}`), '/mnt/games/Quake'],
    steamLibraries: [`${home}/.local/share/Steam`, '/mnt/ssd/SteamLibrary'],
};

describe('gameFolderProblem', () => {
    it.each([
        `${home}/.local/share/Steam/steamapps/common/Ultimate Doom/rerelease`,
        '/mnt/ssd/SteamLibrary/steamapps/common/Homefront_The_Revolution',
        `${home}/.local/share/chimera/content/n64`,
        `${home}/Games`,
        `${home}/Games/ShipOfHarkinan`,
        `${home}/ROMs/n64`,
        `${home}/roms/n64`,
        `${home}/Emulation/roms/psx`,
        `${home}/retrodeck/roms/n64`,
        '/mnt/games/Quake/id1',
    ])('SETTINGS-40: allows the game folder %s', folder => {
        expect(gameFolderProblem(folder, roots)).toBeNull();
    });

    it.each([
        [`${home}/Documents`, /not a game folder/],
        [`${home}/.local/share/Steam/steamapps/common`, /not a game folder/],
        [`${home}/.local/share/Steam/steamapps/compatdata/123`, /not a game folder/],
        ['/mnt/ssd/SteamLibrary', /not a game folder/],
        [`${home}/.var/app/com.example.Port/data`, /not a game folder/],
        [`${home}/.config/retroarch`, /not a game folder/],
        ['/etc', /not a game folder/],
        [`${home}/Gamesx`, /not a game folder/],
    ])('SETTINGS-40: refuses %s, which is no game folder', (folder, problem) => {
        expect(gameFolderProblem(folder, roots)).toMatch(problem);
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
        expect(gameFolderProblem(folder, roots)).toMatch(problem);
    });

    it.each([
        [`${home}/.local/share/Steam/config`, /Steam's settings and logins/],
        [`${home}/.ssh`, /your SSH keys/],
        [home, /your whole home folder/],
    ])('SETTINGS-41: refuses %s even when the player chose a folder holding it', (folder, p) => {
        const chose = { ...roots, folders: [...roots.folders, '/', `${home}/.local/share/Steam`] };
        expect(gameFolderProblem(folder, chose)).toMatch(p);
    });

    it.each([`${home}/Games/../.ssh`, `${home}/Games/./x`, `${home}//Games`, 'Games/x', ''])(
        'SETTINGS-42: refuses %s, which is not a resolved path',
        folder => {
            expect(gameFolderProblem(folder, roots)).toMatch(/a resolved path/);
        },
    );
});
