import fs from 'node:fs';
import path from 'node:path';
import {
    forbiddenFolderProblem,
    GAME_FOLDERS_IN_HOME,
    isWithin,
    judgeFolder,
    neverReadableIn,
    STEAM_GAMES_IN_LIBRARY,
    STEAM_INSTALLS_IN_HOME,
    type GameFolderRoots,
    type NeverReadable,
    type PluginManifest,
} from '@gameslate/sdk';

/*
 * The folders a plugin may read, on this PC (SETTINGS-40..43): the sdk's rule (game-folders.ts)
 * over real paths. Links and `..` are followed first, so a game folder that leads to `~/.ssh` is
 * judged as `~/.ssh`; the game folders, Steam libraries and never-readable places are resolved
 * the same way. Plugins can't write files (their code runs sandboxed with no file access), so
 * the links judged here are the player's own.
 */

/** The rule's roots on this PC, with the ones it had to leave out and why. */
export interface PcGameFolders extends GameFolderRoots {
    /** game folders, Steam libraries and `libraryfolders.vdf` files that couldn't be read, or
     * game folders leading somewhere no plugin may read: left out, the reason kept for the
     * plugin that asks for one */
    dropped: ReadonlyArray<{ folder: string; reason: string }>;
}

/* Linux follows at most 40 links in one path (ELOOP) */
const MAX_LINKS = 40;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const codeOf = (e: unknown) =>
    e instanceof Error && 'code' in e && typeof e.code === 'string' ? e.code : message(e);

/* lstat, or undefined where nothing is (ENOENT); anything else in the way (no permission, a
 * file where a folder should be, a loop) means the path can't be read */
function lstatOrNone(p: string): fs.Stats | undefined {
    try {
        return fs.lstatSync(p);
    } catch (e) {
        if (codeOf(e) === 'ENOENT') return undefined;
        throw new Error(`can't be read: ${p} (${codeOf(e)})`, { cause: e });
    }
}

/** Where `folder` (absolute) really leads: each link followed as the kernel would, `..` taken
 * from where a link leads, and the parts not made yet kept as written. Throws when a part can't
 * be read (no permission, a file in the way, too many links). */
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
        if (++links > MAX_LINKS)
            throw new Error(`can't be read: ${folder} (more than ${MAX_LINKS} links)`);
        const target = fs.readlinkSync(next);
        if (path.isAbsolute(target)) real = '/';
        pending.unshift(...target.split('/').filter(p => p !== '' && p !== '.'));
    }
    return real;
}

/** The library paths in Steam's `libraryfolders.vdf` (a KeyValues text file; keys match in any
 * case). */
export function steamLibraryPaths(vdf: string): string[] {
    return [...vdf.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/gi)].map(m =>
        (m[1] ?? '').replace(/\\(.)/g, '$1'),
    );
}

type Dropped = Array<{ folder: string; reason: string }>;

/* Steam keeps the list in steamapps/ (config/ in older clients). No file: no Steam there, which
 * is expected. A file that can't be read, or lists no library, is left out and said. */
function vdfLibraries(install: string, dropped: Dropped, log: (line: string) => void): string[] {
    return ['steamapps', 'config'].flatMap(d => {
        const file = path.join(install, d, 'libraryfolders.vdf');
        let text: string;
        try {
            text = fs.readFileSync(file, 'utf8');
        } catch (e) {
            if (codeOf(e) === 'ENOENT') return [];
            dropped.push({ folder: file, reason: `can't be read (${codeOf(e)})` });
            return [];
        }
        const paths = steamLibraryPaths(text);
        if (paths.length === 0)
            log(`[plugins] Steam's library list ${file} names no library ("path"): left out`);
        return paths;
    });
}

/** The game folders, Steam libraries and never-readable places on this PC, each resolved. One
 * that can't be read is dropped with the reason, as is a game folder leading to the home folder
 * or a never-readable place: one bad folder never stops the daemon. */
export function gameFolderRoots(homeDir: string, log: (line: string) => void): PcGameFolders {
    const dropped: Dropped = [];
    const resolve = (folder: string): string | null => {
        try {
            return realFolder(folder);
        } catch (e) {
            dropped.push({ folder, reason: message(e) });
            return null;
        }
    };
    const home = resolve(homeDir) ?? homeDir;
    const installs = STEAM_INSTALLS_IN_HOME.map(s => path.join(home, s));
    const listed = installs.flatMap(i => vdfLibraries(i, dropped, log));
    const libraries = [...installs, ...listed].flatMap(l => resolve(l) ?? []);
    const written = neverReadableIn(home);
    /* a link can move a never-readable place into a game folder: judge both forms */
    const moved = written.flatMap((n): NeverReadable[] => {
        const real = resolve(n.folder);
        return real && real !== n.folder ? [{ folder: real, what: n.what }] : [];
    });
    const never = [...written, ...moved];
    const folders = [
        ...new Set(GAME_FOLDERS_IN_HOME.flatMap(f => resolve(path.join(home, f)) ?? [])),
    ];
    /* a game folder that is, or holds, the home folder, or lies inside a never-readable place, is
     * no game folder; one merely holding such a place stays, and that place is refused in it */
    const kept = folders.filter(f => {
        const inside = isWithin(home, f)
            ? forbiddenFolderProblem(f, { home, never })
            : never.find(n => isWithin(f, n.folder));
        if (!inside) return true;
        const why = typeof inside === 'string' ? inside : `that's ${inside.what}`;
        dropped.push({ folder: f, reason: `leads where no plugin may read: ${why}` });
        return false;
    });
    for (const d of dropped)
        log(`[plugins] left out of the game folders: ${d.folder}: ${d.reason}`);
    return { home, folders: kept, steamLibraries: [...new Set(libraries)], never, dropped };
}

/** A manifest's `~/...` folder as an absolute path in `home`. */
export const expandHome = (folder: string, home: string): string =>
    path.join(home, folder.slice(2));

/* `~/...` again, as the player reads it */
const tilde = (folder: string, home: string): string =>
    isWithin(folder, home) ? `~${folder.slice(home.length)}` : folder;

/** What may be done with a manifest folder (SETTINGS-43): read it (its real path); not offer it,
 * since it leads elsewhere (an SD card); or refuse the plugin, since it leads somewhere no plugin
 * may read or can't be read. Each reason in the player's words. */
export type InputFolderVerdict =
    | { verdict: 'game'; dir: string }
    | { verdict: 'elsewhere'; reason: string }
    | { verdict: 'forbidden'; reason: string };

/* a dropped root (or an unreadable Steam library list) the folder depends on */
function droppedFor(asked: string, real: string, pc: PcGameFolders) {
    const inSteam = real.includes(`/${STEAM_GAMES_IN_LIBRARY}/`);
    return pc.dropped.find(
        d =>
            isWithin(asked, d.folder) ||
            isWithin(real, d.folder) ||
            (inSteam && d.folder.endsWith('libraryfolders.vdf')),
    );
}

/* the verdict on one folder the plugin asks for */
function judgeAsked(asked: string, pc: PcGameFolders): InputFolderVerdict {
    const named = tilde(asked, pc.home);
    let real: string;
    try {
        real = realFolder(asked);
    } catch (e) {
        return { verdict: 'forbidden', reason: `asks to read ${named}, which ${message(e)}` };
    }
    const judged = judgeFolder(real, pc);
    if (judged.verdict === 'game') return { verdict: 'game', dir: real };
    const via = real === asked ? '' : `, a link to ${tilde(real, pc.home)}`;
    const dropped = judged.verdict === 'elsewhere' ? droppedFor(asked, real, pc) : undefined;
    if (dropped)
        return {
            verdict: 'forbidden',
            reason: `asks to read ${named}${via}, which needs ${tilde(dropped.folder, pc.home)}: ${dropped.reason}`,
        };
    return { verdict: judged.verdict, reason: `asks to read ${named}${via}: ${judged.reason}` };
}

/** The verdict on a manifest folder (`~/...`) and the subfolders it names in it: the worst of
 * them. */
export function judgeInputFolder(
    folder: string,
    subfolders: readonly string[],
    pc: PcGameFolders,
): InputFolderVerdict {
    const dir = expandHome(folder, pc.home);
    const verdicts = [dir, ...subfolders.map(s => path.join(dir, s))].map(a => judgeAsked(a, pc));
    return (
        verdicts.find(v => v.verdict === 'forbidden') ??
        verdicts.find(v => v.verdict === 'elsewhere') ??
        verdicts[0] ?? { verdict: 'game', dir }
    );
}

/** Why a plugin may not load for the folders its manifest asks to read, or null: only a folder
 * leading somewhere no plugin may read refuses it; one elsewhere is just not offered. */
export function pluginFolderProblem(manifest: PluginManifest, pc: PcGameFolders): string | null {
    for (const input of manifest.games.flatMap(g => g.inputs)) {
        for (const folder of input.folders) {
            const judged = judgeInputFolder(folder, input.subfolders ?? [], pc);
            if (judged.verdict === 'forbidden') return judged.reason;
        }
    }
    return null;
}
