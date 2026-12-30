import fs from 'node:fs';
import path from 'node:path';
import type { NeverReadable } from '@gameslate/sdk';
import { codeOf, listOrNone, UnreadablePath, type FolderHost } from './folder-host.js';
import {
    cantTellText,
    lookupFailureText,
    thisPcKnownFolders,
    type KnownFoldersState,
} from './windows-known-folders.js';
import { guard } from '@gameslate/sdk';

/*
 * The folder rule on Windows (WINDOWS-01..09, docs/specs/windows.md): Windows resolves a path
 * (links, junctions, short names, `..`), the result is judged in a case-folded `/c:/users/…`
 * form by the sdk's own rule, and the never-readable list names Windows' places. The functions
 * take the file system as a parameter, so the rule is tested on Linux.
 */

/** What windowsRealFolder asks of the file system. */
export interface WindowsFs {
    /** Windows' own resolution of an existing path (the final path of its opened handle) */
    realpath(p: string): string;
    isFolder(p: string): boolean;
    /** where a link or junction that is there leads (absolute, or relative to its folder), or
     * null when nothing, or no link, is at `p` */
    linkTarget(p: string): string | null;
    /** whether anything is at `p` (lstat, links not followed) */
    exists(p: string): boolean;
    /** the names in folder `p`, or null when there's no folder there (nothing, or a file);
     * throws when it can't be listed */
    list(p: string): string[] | null;
    /** a text file's contents; throws with Node's error code */
    readText(p: string): string;
}

export const nodeWindowsFs: WindowsFs = {
    realpath: p => fs.realpathSync.native(p),
    isFolder: p => fs.statSync(p).isDirectory(),
    linkTarget: p => {
        const stat = fs.lstatSync(p, { throwIfNoEntry: false });
        return stat?.isSymbolicLink() ? fs.readlinkSync(p) : null;
    },
    exists: p => fs.lstatSync(p, { throwIfNoEntry: false }) !== undefined,
    list: listOrNone,
    readText: p => fs.readFileSync(p, 'utf8'),
};

const win = path.win32;
/* a drive letter, a colon and a separator: what Windows calls a fully qualified DOS path */
const DRIVE_PATH = /^[A-Za-z]:[\\/]/;
/* a drive's root, either slash, or a drive letter alone */
const DRIVE_ROOT = /^[A-Za-z]:[\\/]?$/;

/** Whether `p` is a Windows drive path (`C:\…`, `C:/…`). */
export const isWindowsPath = (p: string): boolean => DRIVE_PATH.test(p) || DRIVE_ROOT.test(p);

/* Names Windows opens as a device in any folder, with any extension (`C:\Games\NUL.txt`) */
const isDeviceName = (part: string): boolean =>
    /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.[^.]*)?$/i.test(part.replace(/[. ]+$/, ''));

/* Why `folder` isn't a plain folder path Windows would read from this disk (WINDOWS-04): a UNC,
 * device or long-path form, a drive-relative or relative path, or a stream name after the
 * drive's colon, or a device's name. */
function plainPathProblem(folder: string): string | null {
    if (folder.startsWith('\\\\') || folder.startsWith('//')) return 'on a network share';
    if (!DRIVE_PATH.test(folder)) return 'not a plain folder path';
    if (folder.slice(2).includes(':')) return 'not a plain folder path';
    if (folder.split(/[\\/]/).some(isDeviceName)) return 'not a plain folder path';
    return null;
}

/** Whether `file` is a plain path on a drive letter, so a screen can name it and the folder rule
 * can judge it (WINDOWS-04): not a share's, a device's or a stream's. */
export const isPlainWindowsPath = (file: string): boolean => plainPathProblem(file) === null;

/* Windows follows at most 63 reparse points in one path */
const MAX_LINKS = 63;

/** Where `folder` (a drive path) really leads, by Windows' own resolution of the longest part
 * that exists, the rest kept as written (WINDOWS-03). Throws an UnreadablePath for a path that
 * isn't a plain drive path or leads to a share (WINDOWS-04), or a part that can't be read. */
export function windowsRealFolder(folder: string, wfs: WindowsFs): string {
    const problem = plainPathProblem(folder);
    if (problem) throw new UnreadablePath(folder, problem);
    let head = win.normalize(folder);
    const tail: string[] = [];
    for (let links = 0; ;) {
        let real: string;
        try {
            real = wfs.realpath(head);
        } catch (e) {
            const code = codeOf(e);
            if (code !== 'ENOENT') throw new UnreadablePath(head, code);
            /* a link to somewhere missing: followed, as Linux's walk does */
            const target = wfs.linkTarget(head);
            if (target !== null) {
                if (++links > MAX_LINKS)
                    throw new UnreadablePath(folder, `more than ${MAX_LINKS} links`);
                head = win.resolve(win.dirname(head), target);
                const led = plainPathProblem(head);
                if (led) throw new UnreadablePath(folder, led);
                continue;
            }
            /* there, but Windows gives it no drive path (a volume mounted with no letter, a
             * shadow copy): reads would go through it, so it can't be judged as not made yet */
            if (wfs.exists(head)) throw new UnreadablePath(folder, 'not a plain folder path');
            const parent = win.dirname(head);
            if (parent === head) throw new UnreadablePath(folder, 'no such drive');
            tail.unshift(win.basename(head));
            head = parent;
            continue;
        }
        /* checked after resolving too: a link, a junction or a mapped drive can lead to a share */
        const led = plainPathProblem(real);
        if (led) throw new UnreadablePath(folder, led);
        if (tail.length === 0) return real;
        if (!wfs.isFolder(real)) throw new UnreadablePath(real, 'ENOTDIR');
        return win.join(real, ...tail);
    }
}

/* Folds one character at a time, never changing a name's length: through upper case first, as
 * NTFS compares names (`ſ` is `S`), then lower, to meet the sdk's lower-case names
 * (`steamapps/common`). A character whose fold would change its length stays as it is. */
function foldCase(s: string): string {
    let out = '';
    for (const c of s) {
        const upper = c.toUpperCase();
        const folded = upper.length === c.length ? upper.toLowerCase() : c.toLowerCase();
        out += folded.length === c.length ? folded : c;
    }
    return out;
}

/** The form the sdk's rule judges a Windows drive path in: `C:\Users\Bob` is `/c:/users/bob`
 * (WINDOWS-01, 02). Throws on a path that isn't a drive path: only resolved paths are judged. */
export function windowsRuleForm(p: string): string {
    guard(isWindowsPath(p), `not a Windows drive path: ${p}`);
    const parts = win
        .normalize(p)
        .split('\\')
        .filter(s => s !== '');
    return foldCase(['', ...parts].join('/'));
}

/** How a screen names a Windows path: `~/Games/PSX` in the home folder, the folder's own case,
 * else only its last part (WINDOWS-08). */
export function windowsShown(folder: string, home: string): string {
    const f = win.normalize(folder);
    const h = win.normalize(home);
    const [rf, rh] = [windowsRuleForm(f), windowsRuleForm(h)];
    if (rf === rh) return '~';
    if (rf.startsWith(`${rh}/`))
        return `~${f.slice(h.replace(/\\$/, '').length).replace(/\\/g, '/')}`;
    const last = win.basename(f);
    return last === '' ? f : `…/${last}`;
}

const SAVED_LOGINS = "Windows' saved logins and keys";
const BROWSER = "a web browser's profile";
const APP_DATA = "your apps' settings and data (AppData)";
const STEAM_LOGINS = "Steam's settings and logins";
const WINDOWS_OWN = "Windows' own files";

/* Credential Manager, DPAPI's master keys, the vault and the user's keys and certificates */
const LOGIN_FOLDERS = ['Credentials', 'Protect', 'Vault', 'Crypto', 'SystemCertificates'];
const LOCAL_BROWSERS = [
    'Google\\Chrome',
    'Microsoft\\Edge',
    'BraveSoftware',
    'Chromium',
    'Vivaldi',
    'Opera Software',
    'Mozilla',
    'librewolf',
];
/* the player's own files: never game folders, and often moved out of the profile to another
 * drive (OneDrive, or a drive a game folder may lead to). The defaults are listed whatever
 * Windows says, so the list never shrinks (FILES-17). */
const KNOWN_FOLDERS = [
    'Documents',
    'Desktop',
    'Downloads',
    'Pictures',
    'Music',
    'Videos',
    'OneDrive',
];
const ONEDRIVE_VARIABLES = ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial'];
export const OWN_FILES = 'your own files';
const ROAMING_BROWSERS = ['Opera Software', 'Mozilla', 'librewolf'];

type Env = Readonly<Record<string, string | undefined>>;

/* The environment's value for a place, beside its default: both are listed, so a moved folder
 * adds a place and never takes one away (the security design's table). */
const placesOf = (fallback: string, value: string | undefined): string[] => [
    ...new Set([fallback, ...(value !== undefined && isWindowsPath(value) ? [value] : [])]),
];

/* what Windows' lookup found (FILES-17, 20); nothing before it answers */
const knownOf = (known: KnownFoldersState) =>
    known.kind === 'known' ? known.folders : { ownFiles: [], steam: [] };

/** Steam's own folders: where its installer puts it, and where the registry says it is
 * (FILES-20). */
export function windowsSteamInstalls(env: Env, known: KnownFoldersState): string[] {
    return [
        ...[
            ...placesOf('C:\\Program Files (x86)', env['ProgramFiles(x86)']),
            ...placesOf('C:\\Program Files', env.ProgramFiles),
        ].map(p => win.join(p, 'Steam')),
        ...knownOf(known).steam.map(p => win.normalize(p)),
    ];
}

/** Windows' never-readable places for the home folder `home` (WINDOWS-05..07, FILES-17, 20),
 * as written; the closest name first, since the rule says the first that matches. */
export function windowsNeverReadable(
    home: string,
    env: Env,
    known: KnownFoldersState,
): NeverReadable[] {
    const at = (base: string, rel: string, what: string) => ({ folder: win.join(base, rel), what });
    const roaming = placesOf(win.join(home, 'AppData', 'Roaming'), env.APPDATA);
    const local = placesOf(win.join(home, 'AppData', 'Local'), env.LOCALAPPDATA);
    return [
        ...[...roaming, ...local].flatMap(r =>
            LOGIN_FOLDERS.map(f => at(r, `Microsoft\\${f}`, SAVED_LOGINS)),
        ),
        ...local.flatMap(l => LOCAL_BROWSERS.map(b => at(l, b, BROWSER))),
        ...roaming.flatMap(r => ROAMING_BROWSERS.map(b => at(r, b, BROWSER))),
        ...roaming.map(r => at(r, 'gnupg', 'your GnuPG keys')),
        at(home, 'AppData', APP_DATA),
        ...[...roaming, ...local].map(folder => ({ folder, what: APP_DATA })),
        ...KNOWN_FOLDERS.map(f => at(home, f, OWN_FILES)),
        ...ONEDRIVE_VARIABLES.flatMap(v => {
            const value = env[v];
            return value !== undefined && isWindowsPath(value)
                ? [{ folder: value, what: OWN_FILES }]
                : [];
        }),
        ...knownOf(known).ownFiles.map(folder => ({ folder, what: OWN_FILES })),
        ...(env.GAMESLATE_APP_DIR !== undefined && isWindowsPath(env.GAMESLATE_APP_DIR)
            ? [{ folder: env.GAMESLATE_APP_DIR, what: "GameSlate's own files" }]
            : []),
        at(home, '.ssh', 'your SSH keys'),
        at(home, '.gnupg', 'your GnuPG keys'),
        at(home, '.config\\gameslate', "GameSlate's own settings"),
        at(home, '.local\\share\\gameslate', "GameSlate's own data"),
        at(home, '.cache\\gameslate', "GameSlate's own data"),
        ...windowsSteamInstalls(env, known).flatMap(s => [
            at(s, 'config', STEAM_LOGINS),
            at(s, 'userdata', STEAM_LOGINS),
        ]),
        ...placesOf('C:\\Windows', env.SystemRoot).map(folder => ({ folder, what: WINDOWS_OWN })),
        ...placesOf('C:\\ProgramData', env.ProgramData).map(p => at(p, 'Microsoft', WINDOWS_OWN)),
    ];
}

/** Why a folder (rule form) is never readable by its names wherever it is, or null: a drive's
 * root (it holds the drive's recycle bin), the recycle bin and System Volume Information, any
 * account's AppData or .ssh under `Users`, and a folder named Steam holding its logins
 * (WINDOWS-05..07). */
export function windowsNamedProblem(rule: string): string | null {
    const parts = rule.split('/').slice(1);
    if (parts.length === 1) return `it holds ${WINDOWS_OWN}`;
    if (parts.includes('$recycle.bin') || parts.includes('system volume information'))
        return `that's ${WINDOWS_OWN}`;
    for (let i = parts.indexOf('users'); i >= 0; i = parts.indexOf('users', i + 1)) {
        const below = parts[i + 2];
        if (below === 'appdata') return `that's ${APP_DATA}`;
        if (below === '.ssh') return "that's your SSH keys";
    }
    for (let i = parts.indexOf('steam'); i >= 0; i = parts.indexOf('steam', i + 1)) {
        const below = parts[i + 1];
        if (below === undefined) return `it holds ${STEAM_LOGINS}`;
        if (below === 'config' || below === 'userdata') return `that's ${STEAM_LOGINS}`;
    }
    return null;
}

/** Why a running game's folder (rule form) isn't a place games are kept on Windows, or null
 * (GAMEDIR-05): `Program Files`, `Program Files (x86)` and `ProgramData` themselves (Windows'
 * own folder, a drive's root and the player's own folders are never-readable already), and
 * another account's folder, and a hidden folder of the home folder. */
export function windowsPlaceProblem(rule: string, home: string, env: Env): string | null {
    const roots = [
        ...placesOf('C:\\Program Files (x86)', env['ProgramFiles(x86)']),
        ...placesOf('C:\\Program Files', env.ProgramFiles),
        ...placesOf('C:\\ProgramData', env.ProgramData),
    ].map(windowsRuleForm);
    if (roots.includes(rule)) return "a folder holding every program's files";
    const parts = rule.split('/').slice(1);
    if (parts[1] === 'users' && !isWithinRule(rule, home)) return "another account's folder";
    /* a hidden folder of the home folder (`.config`, `AppData` is never-readable already) */
    const below = isWithinRule(rule, home) ? rule.slice(home.length + 1).split('/') : [];
    if (below.some(p => p.startsWith('.'))) return 'in a hidden folder of your home folder';
    return null;
}

const isWithinRule = (rule: string, home: string): boolean =>
    rule === home || rule.startsWith(`${home}/`);

/** The folder rule's view of Windows, with Windows' last answer on where the player's own
 * files and Steam are (FILES-17..20). */
export function windowsHost(
    env: Env,
    wfs: WindowsFs = nodeWindowsFs,
    known: () => KnownFoldersState = () => thisPcKnownFolders.current(),
): FolderHost {
    return {
        realFolder: folder => windowsRealFolder(folder, wfs),
        ruleForm: windowsRuleForm,
        join: (...parts) => win.join(...parts),
        parentOf: p => win.dirname(p),
        list: p => wfs.list(p),
        readText: p => wfs.readText(p),
        steamInstalls: () => windowsSteamInstalls(env, known()),
        neverReadable: home => windowsNeverReadable(home, env, known()),
        namedProblem: windowsNamedProblem,
        manifestProblem: windowsManifestProblem,
        placeProblem: (rule, home) => windowsPlaceProblem(rule, home, env),
        buildFoldersProblem: () => {
            const answer = known();
            return answer.kind === 'known' ? null : cantTellText(lookupFailureText(answer.failure));
        },
        foldersStamp: () => {
            const answer = known();
            return answer.kind === 'known' ? JSON.stringify(answer.folders) : answer.failure.why;
        },
    };
}

/* characters Windows doesn't allow in a name, or reads as something else (a stream, a wildcard),
 * besides the control characters (below 0x20) */
const NOT_IN_A_NAME = /[\\:<>"|?*]/;
const FIRST_PRINTABLE = 0x20;
const hasControl = (name: string): boolean =>
    [...name].some(c => c.charCodeAt(0) < FIRST_PRINTABLE);

/** Why a manifest's folder (`~/…`) or subfolder can't be read on Windows as written, or null:
 * a backslash (which would turn `a\..\.hidden` into a path the manifest's rule never saw), a
 * stream or wildcard character, a name ending in a dot or a space (which Windows drops), or a
 * device's name (WINDOWS-04). */
export function windowsManifestProblem(folder: string): string | null {
    const parts = folder.replace(/^~\//, '').split('/');
    const bad = parts.some(
        p =>
            NOT_IN_A_NAME.test(p) ||
            hasControl(p) ||
            /[. ]$/.test(p) ||
            isDeviceName(p) ||
            /^conin\$|^conout\$/i.test(p),
    );
    return bad ? 'not a plain folder path' : null;
}
