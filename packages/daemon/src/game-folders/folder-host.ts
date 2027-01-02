import fs from 'node:fs';
import path from 'node:path';
import {
    isWithin,
    neverReadableIn,
    STEAM_INSTALLS_IN_HOME,
    type NeverReadable,
} from '@mabelguide/sdk';
import { askedOnce } from './folder-disk.js';

/*
 * What the folder rule needs from the system it runs on (SETTINGS-40..43, WINDOWS-01..10):
 * where a path really leads, the form the sdk's rule judges, and the places it names. Linux's
 * is the rule as it was (WINDOWS-10); Windows' is in windows-folders.ts.
 */

/** A path that couldn't be followed: where, and why (an error code, or too many links). The
 * message, with the full path, is for the journal; screens get `unreadableText`. */
export class UnreadablePath extends Error {
    constructor(
        readonly at: string,
        readonly why: string,
    ) {
        super(`can't be read: ${at} (${why})`);
    }
}

export interface FolderHost {
    /** Where `folder` (absolute, in this system's form) really leads, links followed and the
     * parts not made yet kept as written. Throws an UnreadablePath when it can't be followed. */
    realFolder(folder: string): string;
    /** The form the sdk's rule judges: `/`-separated from `/`, and on a system that matches names
     * in any case, case-folded (WINDOWS-02). */
    ruleForm(real: string): string;
    join(...parts: string[]): string;
    /** the folder holding `p`, or `p` itself at a root */
    parentOf(p: string): string;
    /** The names in folder `p`, or null when nothing, or no folder, is there. Throws an
     * UnreadablePath when it can't be listed. */
    list(p: string): string[] | null;
    /** A text file's contents (Steam's library list); throws with Node's error code. */
    readText(p: string): string;
    /** Steam's installs, as written: their libraries' games are game folders */
    steamInstalls(home: string): string[];
    /** The never-readable places, as written (SETTINGS-41, WINDOWS-05..07). */
    neverReadable(home: string): NeverReadable[];
    /** Why a folder in rule form is never readable by its own names, wherever it is (a Steam
     * folder anywhere on Windows), or null. */
    namedProblem(rule: string): string | null;
    /** Why a manifest's folder or subfolder, as written, can't be read here, or null. */
    manifestProblem(written: string): string | null;
    /** Why no folder may be offered for map builds now, or null: on Windows, until Windows has
     * said where the player's own files are (FILES-19). */
    buildFoldersProblem(): string | null;
    /** What the system last said about where the player's own folders are, as text: another
     * answer is another text, so a look made before it is not kept (SETTINGS-860). Empty where the
     * rule asks no one. */
    foldersStamp(): string;
    /** Why a running game's folder (rule form, resolved) isn't a place games are kept, or null:
     * the system's own folders, a mounted disk as a whole, another account's folder
     * (GAMEDIR-04, 05). `home` is the player's, in rule form. */
    placeProblem(rule: string, home: string): string | null;
}

/* Linux follows at most 40 links in one path (ELOOP) */
const MAX_LINKS = 40;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const codeOf = (e: unknown) =>
    e instanceof Error && 'code' in e && typeof e.code === 'string' ? e.code : message(e);

/* lstat, or undefined where nothing is (ENOENT); anything else in the way (no permission, a
 * file where a folder should be, a loop) means the path can't be read */
function lstatOrNone(p: string): fs.Stats | undefined {
    try {
        return fs.lstatSync(p);
    } catch (e) {
        if (codeOf(e) === 'ENOENT') return undefined;
        throw new UnreadablePath(p, codeOf(e));
    }
}

/** `listOrNone` (the Windows rule lists through it too) over the entries `entries` gives, for a look that holds them (SETTINGS-909). */
export const namesFromEntries =
    (entries: (dir: string) => readonly fs.Dirent[]) =>
    (dir: string): string[] | null => {
        try {
            return entries(dir).map(entry => entry.name);
        } catch (failure) {
            // Reported: anything but "nothing there" is thrown as UnreadablePath.
            const code = codeOf(failure);
            if (code === 'ENOENT' || code === 'ENOTDIR') return null;
            throw new UnreadablePath(dir, code);
        }
    };

/** The names in folder `p` (links followed), or null when nothing, or no folder, is there;
 * throws an UnreadablePath when it can't be listed. */
export function listOrNone(p: string): string[] | null {
    try {
        return fs.readdirSync(p);
    } catch (e) {
        const code = codeOf(e);
        if (code === 'ENOENT' || code === 'ENOTDIR') return null;
        throw new UnreadablePath(p, code);
    }
}

/** Where `folder` (absolute) really leads on Linux: each link followed as the kernel would, `..`
 * taken from where a link leads, and the parts not made yet kept as written. Throws when a part
 * can't be read (no permission, a file in the way, too many links). */
export const realFolder = (folder: string): string => followed(folder, lstatOrNone);

/** `realFolder` for one look: each part of a path is asked of the disk once, however many folders
 * lie below it (SETTINGS-909). */
export function realFolderOnce(): (folder: string) => string {
    const lstat = askedOnce(lstatOrNone);
    return folder => followed(folder, lstat);
}

function followed(folder: string, lstat: (p: string) => fs.Stats | undefined): string {
    const pending = folder.split('/').filter(p => p !== '' && p !== '.');
    let real = '/';
    let links = 0;
    for (let part = pending.shift(); part !== undefined; part = pending.shift()) {
        if (part === '..') {
            real = path.dirname(real);
            continue;
        }
        const next = path.join(real, part);
        if (!lstat(next)?.isSymbolicLink()) {
            real = next;
            continue;
        }
        if (++links > MAX_LINKS) throw new UnreadablePath(folder, `more than ${MAX_LINKS} links`);
        const target = fs.readlinkSync(next);
        if (path.isAbsolute(target)) real = '/';
        pending.unshift(...target.split('/').filter(p => p !== '' && p !== '.'));
    }
    return real;
}

/* the player's own folders by their usual names (xdg-user-dirs); a moved one isn't known
 * (the residual in docs/specs/game-folder.md) */
const USER_FOLDERS = [
    'Documents',
    'Downloads',
    'Desktop',
    'Pictures',
    'Music',
    'Videos',
    'Public',
    'Templates',
];

/* where a mounted disk's own top is: the folder is `<parent>/<levels of volume>` and a game
 * folder lies below it. `/opt/<name>` is a game's own folder, nothing above it. `user` is the
 * level that names an account, which must be the player's. */
const VOLUMES: ReadonlyArray<{ parent: string; levels: number; user: boolean }> = [
    { parent: '/opt', levels: 0, user: false },
    { parent: '/mnt', levels: 1, user: false },
    { parent: '/media', levels: 2, user: true },
    { parent: '/run/media', levels: 2, user: true },
];

/* a copy of a home or system folder on a disk: its names say so (GAMEDIR-05) */
const COPIES = [
    'home',
    'users',
    'root',
    'etc',
    'usr',
    'var',
    'bin',
    'sbin',
    'lib',
    'lib32',
    'lib64',
    'libx32',
    'boot',
    'proc',
    'sys',
    'dev',
    'program files',
    'program files (x86)',
    'programdata',
    '$recycle.bin',
    /* eslint-disable-next-line no-restricted-syntax -- a folder's name on a mounted disk, not the system Mabel runs on */
    'windows',
    'system volume information',
];

/* the player's own folders as `user-dirs.dirs` names them: `$HOME/Media/Filme` (any depth) or an
 * absolute path anywhere, beside the English ones; no file, or one that can't be read, adds none.
 * A line set to the home folder itself turns that folder off, so it names none. */
function userFolders(home: string): string[] {
    let text = '';
    try {
        text = fs.readFileSync(path.posix.join(home, '.config', 'user-dirs.dirs'), 'utf8');
    } catch (e) {
        /* Recovered: no such file means the usual names only; the English list still refuses */
        void e;
    }
    const named = [...text.matchAll(/^XDG_\w+_DIR="([^"\n]+)"/gm)].flatMap(m => {
        const value = (m[1] ?? '').replace(/^\$\{?HOME\}?(?=\/|$)/, home);
        return path.posix.isAbsolute(value) ? [path.posix.normalize(value).replace(/\/$/, '')] : [];
    });
    const english = USER_FOLDERS.map(n => path.posix.join(home, n));
    return [...english, ...named].filter(d => d !== '' && !isWithin(home, d));
}

/* whether `rule` is inside one of the player's own folders, as written or where a link of
 * theirs leads (`~/Videos` pointing at a disk), compared in any letter case */
function userFolderProblem(rule: string, home: string): string | null {
    const lower = rule.toLowerCase();
    for (const dir of userFolders(home)) {
        const asWritten = rule.split('/').slice(0, dir.split('/').length).pop() ?? '';
        let real: string;
        try {
            real = realFolder(dir);
        } catch (e) {
            /* Recovered: a personal folder that can't be followed can't be told apart from its
             * target, so the rule refuses */
            void e;
            return `in your ${path.posix.basename(dir)} folder (it can't be checked)`;
        }
        if (isWithin(lower, dir.toLowerCase())) return `in your ${asWritten} folder`;
        if (isWithin(lower, real.toLowerCase()))
            return `in your ${path.posix.basename(dir)} folder`;
    }
    return null;
}

/* a place inside the player's own home folder */
function homePlaceProblem(rule: string, home: string): string | null {
    const parts = rule.slice(home.length + 1).split('/');
    /* a game in Steam's own install in a hidden folder (`~/.local/share/Steam`): the Steam
     * check refuses all of the install but its games */
    const games = parts.findIndex(
        (p, i) => p === 'steamapps' && parts[i + 1] === 'common' && parts[i + 2] !== undefined,
    );
    const before = parts.slice(0, games < 0 ? parts.length : games).join('/');
    const inSteam = games >= 0 && STEAM_INSTALLS_IN_HOME.some(s => s === before);
    return !inSteam && parts.some(p => p.startsWith('.'))
        ? 'in a hidden folder of your home folder'
        : null;
}

/* a place below a mounted volume's top, or `/opt` */
function volumePlaceProblem(rule: string, home: string, volume: (typeof VOLUMES)[number]) {
    const { parent, levels, user } = volume;
    const parts = rule.slice(parent.length + 1).split('/');
    if (parts.length <= levels) return 'a whole disk, not a game folder';
    if (user && parts[0] !== path.posix.basename(home)) return "another account's folder";
    const below = parts.slice(levels);
    if (below.some(p => p.startsWith('.'))) return 'in a hidden folder';
    return COPIES.includes((below[0] ?? '').toLowerCase())
        ? 'a copy of a home or system folder'
        : null;
}

/** Linux's place rule (GAMEDIR-05): inside the home folder (not hidden, not the player's own
 * folders), under `/opt`, or below a mounted volume's top, the player's own volume there. */
export function posixPlaceProblem(rule: string, home: string): string | null {
    const own = userFolderProblem(rule, home);
    if (own) return own;
    if (isWithin(rule, home)) return homePlaceProblem(rule, home);
    const volume = VOLUMES.find(v => rule.startsWith(`${v.parent}/`));
    return volume ? volumePlaceProblem(rule, home, volume) : 'not a place games are kept';
}

/** Linux's (and any POSIX system's): the rule judges real paths as they are. */
export const posixHost: FolderHost = {
    realFolder,
    ruleForm: real => real,
    join: (...parts) => path.posix.join(...parts),
    parentOf: p => path.posix.dirname(p),
    list: listOrNone,
    readText: p => fs.readFileSync(p, 'utf8'),
    steamInstalls: home => STEAM_INSTALLS_IN_HOME.map(s => path.posix.join(home, s)),
    neverReadable: neverReadableIn,
    namedProblem: () => null,
    manifestProblem: () => null,
    buildFoldersProblem: () => null,
    foldersStamp: () => '',
    placeProblem: posixPlaceProblem,
};
