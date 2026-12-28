/*
 * Which folders a plugin may ask to read (SETTINGS-40..43, #17): its asset code reads every file
 * in a folder it is offered and may show it in what it builds, and the player may not know what
 * a plugin from a link does (only the PC or a device it paired may install one since
 * 2026-12-18, PAIRING-16). So a plugin gets game folders only, and never the places
 * secrets live, even inside one of those. Pure string rules over resolved paths: the daemon
 * resolves links and `..` and finds Steam's libraries (packages/daemon/src/game-folders/game-folders.ts); the
 * manifest schema runs the same rule on the folder as written (`homeFolderProblem`).
 */

/** A place no plugin may read, and what the player is told it is. */
export interface NeverReadable {
    folder: string;
    what: string;
}

/** Where the rule looks; every path absolute (or `~`-rooted for a manifest), links resolved. */
export interface GameFolderRoots {
    /** the player's home folder */
    home: string;
    /** folders whose whole tree is game data: ChimeraOS content, emulator, ROM and port folders */
    folders: readonly string[];
    /** Steam libraries (each holding `steamapps/`): Steam's own and those `libraryfolders.vdf`
     * lists. Only a game's folder in `steamapps/common/` is game data. */
    steamLibraries: readonly string[];
    /** never readable, nor any folder holding one (SETTINGS-41): `neverReadableIn(home)`, and
     * on a PC each of those resolved too, since a link can move one into a game folder */
    never: readonly NeverReadable[];
}

/** Game, emulator, ROM and port folders under the home folder (SETTINGS-40). */
export const GAME_FOLDERS_IN_HOME = [
    '.local/share/chimera/content',
    /* Ship of Harkinian 9.3's AppImage keeps a new install here (#341, SETTINGS-142): that folder
     * alone, never `~/.local/share` or its neighbours, and never a folder `$XDG_DATA_HOME` names
     * unless it is this one */
    '.local/share/soh',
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

/** The never-readable places in `home`, as written. */
export function neverReadableIn(home: string): NeverReadable[] {
    return NEVER_IN_HOME.map(([rel, what]) => ({ folder: `${home}/${rel}`, what }));
}

const WINE_USERS = "a Windows prefix's user folders (launcher logins)";
const WINE_STEAM = "a Windows Steam's settings and logins";

/* A Wine or Proton prefix keeps launcher logins (Ubisoft, Battle.net, Steam's loginusers.vdf)
 * in `drive_c/users` and in a Windows Steam (`drive_c/Program Files (x86)/Steam`, or a Steam
 * installed anywhere in `drive_c`, whose `config` and `userdata` hold its logins), wherever the
 * prefix is: Lutris and Heroic put theirs under ~/Games. A segment rule, so it holds in any game
 * folder, matched in any case since a prefix on exFAT, vfat or a casefolded disk may be spelt
 * `Drive_C/Users`. */
function windowsPrefixProblem(folder: string): string | null {
    const parts = folder.toLowerCase().split('/');
    for (let i = parts.indexOf('drive_c'); i >= 0; i = parts.indexOf('drive_c', i + 1)) {
        const problem = insidePrefixProblem(parts.slice(i + 1));
        if (problem) return problem;
    }
    return null;
}

/* the rule for the parts below one `drive_c` (lower-case) */
function insidePrefixProblem(rest: readonly string[]): string | null {
    const [first, second] = rest;
    if (first === undefined) return `it holds ${WINE_USERS}`;
    if (first === 'users') return `that's ${WINE_USERS}`;
    if (first.startsWith('program files')) {
        if (second === undefined) return `it holds ${WINE_STEAM}`;
        if (second === 'steam') return `that's ${WINE_STEAM}`;
    }
    /* every `steam` below: a game folder named Steam may hold the real one */
    for (let i = rest.indexOf('steam'); i >= 0; i = rest.indexOf('steam', i + 1)) {
        const below = rest[i + 1];
        if (below === undefined) return `it holds ${WINE_STEAM}`;
        if (below === 'config' || below === 'userdata') return `that's ${WINE_STEAM}`;
    }
    return null;
}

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

/** Why no plugin may read `folder` whatever the game folders are (SETTINGS-41), or null. */
export function forbiddenFolderProblem(
    folder: string,
    roots: Pick<GameFolderRoots, 'home' | 'never'>,
): string | null {
    if (folder === roots.home) return 'your whole home folder';
    if (isWithin(roots.home, folder)) return 'it holds your home folder';
    for (const never of roots.never) {
        if (isWithin(folder, never.folder)) return `that's ${never.what}`;
        if (isWithin(never.folder, folder)) return `it holds ${never.what}`;
    }
    return windowsPrefixProblem(folder);
}

const NOT_A_GAME_FOLDER =
    'not a game folder (plugins may read a game in a Steam library, ChimeraOS content, and emulator, ROM and port folders)';

/** What the rule makes of a resolved folder: a game folder; a place no plugin may read; or
 * neither (a folder elsewhere, such as an SD card a ROM folder links to). */
export type FolderVerdict =
    | { verdict: 'game' }
    | { verdict: 'forbidden'; reason: string }
    | { verdict: 'elsewhere'; reason: string };

/** The verdict on a resolved `folder` (SETTINGS-40..42). */
export function judgeFolder(folder: string, roots: GameFolderRoots): FolderVerdict {
    if (!isResolved(folder))
        return { verdict: 'forbidden', reason: 'not a resolved path (no "." or ".." parts)' };
    const forbidden = forbiddenFolderProblem(folder, roots);
    if (forbidden) return { verdict: 'forbidden', reason: forbidden };
    const inSteam = roots.steamLibraries.some(lib => {
        const games = `${lib}/${STEAM_GAMES_IN_LIBRARY}`;
        return folder !== games && isWithin(folder, games);
    });
    return inSteam || roots.folders.some(f => isWithin(folder, f))
        ? { verdict: 'game' }
        : { verdict: 'elsewhere', reason: NOT_A_GAME_FOLDER };
}

/** Why a plugin may not read the resolved `folder`, or null. */
export function gameFolderProblem(folder: string, roots: GameFolderRoots): string | null {
    const judged = judgeFolder(folder, roots);
    return judged.verdict === 'game' ? null : judged.reason;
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
        never: neverReadableIn(MANIFEST_HOME),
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
