import fs from 'node:fs';
import path from 'node:path';
import { neverReadableIn, STEAM_INSTALLS_IN_HOME, type NeverReadable } from '@gameslate/sdk';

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
export function realFolder(folder: string): string {
    const pending = folder.split('/').filter(p => p !== '' && p !== '.');
    let real = '/';
    let links = 0;
    for (let part = pending.shift(); part !== undefined; part = pending.shift()) {
        if (part === '..') {
            real = path.dirname(real);
            continue;
        }
        const next = path.join(real, part);
        if (!lstatOrNone(next)?.isSymbolicLink()) {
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
};
