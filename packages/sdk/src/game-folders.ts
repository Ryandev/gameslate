/*
 * Which folders a plugin may ask to read (SETTINGS-40..43, #17): its asset code reads every file
 * in a folder it is offered and may show it in what it builds, and since 2026-12-12 any device on
 * the network may install a plugin. So a plugin gets game folders only, and never the places
 * secrets live, even inside one of those. Pure string rules over resolved paths: the daemon
 * resolves links and `..` and finds Steam's libraries (packages/daemon/src/game-folders.ts); the
 * manifest schema runs the same rule on the folder as written (`homeFolderProblem`).
 */

/** Where the rule looks; every path absolute (or `~`-rooted for a manifest), links resolved. */
export interface GameFolderRoots {
    /** the player's home folder */
    home: string;
    /** folders whose whole tree is game data: ChimeraOS content, emulator, ROM and port
     * folders, and any the player chose for a game */
    folders: readonly string[];
    /** Steam libraries (each holding `steamapps/`): Steam's own and those `libraryfolders.vdf`
     * lists. Only a game's folder in `steamapps/common/` is game data. */
    steamLibraries: readonly string[];
}

/** Game, emulator, ROM and port folders under the home folder (SETTINGS-40). */
export const GAME_FOLDERS_IN_HOME = [
    '.local/share/chimera/content',
    'Games',
    'ROMs',
    'roms',
    'Emulation',
    'retrodeck',
] as const;

/** Where Steam installs itself under the home folder: its libraries, and its settings. */
export const STEAM_INSTALLS_IN_HOME = [
    '.local/share/Steam',
    '.steam/steam',
    '.steam/root',
    '.steam/debian-installation',
    '.var/app/com.valvesoftware.Steam/.local/share/Steam',
] as const;

export const STEAM_GAMES_IN_LIBRARY = 'steamapps/common';

const BROWSER_PROFILES = [
    '.mozilla',
    '.librewolf',
    '.config/google-chrome',
    '.config/chromium',
    '.config/BraveSoftware',
    '.config/microsoft-edge',
    '.config/vivaldi',
    '.config/opera',
    'snap/firefox',
    'snap/chromium',
    '.var/app/org.mozilla.firefox',
    '.var/app/com.google.Chrome',
    '.var/app/org.chromium.Chromium',
    '.var/app/com.brave.Browser',
    '.var/app/com.microsoft.Edge',
    '.var/app/io.gitlab.librewolf-community',
];

/* Never readable, nor any folder holding one (SETTINGS-41): home-relative, with what the player
 * is told it is. Steam's `ssfn` login files sit beside `userdata` and `config`, so the Steam
 * folder holding them is refused as their holder. */
const NEVER_IN_HOME: ReadonlyArray<readonly [string, string]> = [
    ['.ssh', 'your SSH keys'],
    ['.gnupg', 'your GnuPG keys'],
    ['.local/share/keyrings', 'your keyrings'],
    ['.local/share/kwalletd', 'your keyrings'],
    ['.password-store', 'your passwords'],
    ...STEAM_INSTALLS_IN_HOME.flatMap(s => [
        [`${s}/userdata`, "Steam's settings and logins"] as const,
        [`${s}/config`, "Steam's settings and logins"] as const,
    ]),
    ...BROWSER_PROFILES.map(b => [b, "a web browser's profile"] as const),
    ['.config/gameslate', "GameSlate's own settings"],
    ['.local/share/gameslate', "GameSlate's own data"],
];

/** Whether `child` is `parent` or inside it. */
export function isWithin(child: string, parent: string): boolean {
    return child === parent || child.startsWith(parent.endsWith('/') ? parent : `${parent}/`);
}

/* An absolute path (or `~`-rooted) with no empty, `.` or `..` part: what resolving gives. */
function isResolved(folder: string): boolean {
    if (folder === '/') return true;
    if (folder === '') return false;
    const [first, ...rest] = folder.split('/');
    return (first === '' || first === '~') && rest.every(p => p !== '' && p !== '.' && p !== '..');
}

/** Why no plugin may read `folder` whatever the roots (SETTINGS-41), or null. */
export function forbiddenFolderProblem(folder: string, home: string): string | null {
    if (folder === home) return 'your whole home folder';
    if (isWithin(home, folder)) return 'it holds your home folder';
    for (const [never, what] of NEVER_IN_HOME) {
        const denied = `${home}/${never}`;
        if (isWithin(folder, denied)) return `that's ${what}`;
        if (isWithin(denied, folder)) return `it holds ${what}`;
    }
    return null;
}

const NOT_A_GAME_FOLDER =
    'not a game folder (plugins may read a game in a Steam library, ChimeraOS content, emulator, ROM and port folders, or a folder you chose)';

/** Why a plugin may not read the resolved `folder`, or null (SETTINGS-40..42). */
export function gameFolderProblem(folder: string, roots: GameFolderRoots): string | null {
    if (!isResolved(folder)) return 'not a resolved path (no "." or ".." parts)';
    const forbidden = forbiddenFolderProblem(folder, roots.home);
    if (forbidden) return forbidden;
    const inSteam = roots.steamLibraries.some(lib => {
        const games = `${lib}/${STEAM_GAMES_IN_LIBRARY}`;
        return folder !== games && isWithin(folder, games);
    });
    return inSteam || roots.folders.some(f => isWithin(folder, f)) ? null : NOT_A_GAME_FOLDER;
}

const MANIFEST_HOME = '~';

/** Why a manifest may not offer `folder` (as written, `~/...`), or null: the rule above on the
 * folder as written, where any `<library>/steamapps/common/<game>` may be a library Steam lists
 * (the daemon checks that against the vdf, with links resolved), and no hidden folder is named
 * below where games live. */
export function homeFolderProblem(folder: string): string | null {
    if (!/^~\/[^\0]+$/.test(folder)) return 'a folder under the home directory, starting with ~/';
    const at = folder.indexOf(`/${STEAM_GAMES_IN_LIBRARY}/`);
    const library = at >= 0 ? folder.slice(0, at) : null;
    const folders = GAME_FOLDERS_IN_HOME.map(f => `${MANIFEST_HOME}/${f}`);
    const problem = gameFolderProblem(folder, {
        home: MANIFEST_HOME,
        folders,
        steamLibraries: library === null ? [] : [library],
    });
    if (problem) return problem;
    const root = library ?? folders.find(f => isWithin(folder, f)) ?? folder;
    return folder
        .slice(root.length)
        .split('/')
        .some(p => p.startsWith('.'))
        ? 'no hidden folders below where the game lives'
        : null;
}
