import fs from 'node:fs';
import path from 'node:path';
import {
    forbiddenFolderProblem,
    GAME_FOLDERS_IN_HOME,
    gameFolderProblem,
    isWithin,
    STEAM_INSTALLS_IN_HOME,
    type GameFolderRoots,
    type PluginManifest,
} from '@gameslate/sdk';

/*
 * The folders a plugin may read, on this PC (SETTINGS-40..43): the sdk's rule (game-folders.ts)
 * over real paths. Links and `..` are followed first, so a game folder that leads to `~/.ssh` is
 * judged as `~/.ssh`, and the game folders and Steam libraries themselves are resolved the same
 * way. Plugins can't write files (their code runs sandboxed with no file access), so the links
 * judged here are the player's own.
 */

/* Linux follows at most 40 links in one path (ELOOP) */
const MAX_LINKS = 40;

/** Where `folder` (absolute) really leads: each link followed as the kernel would, `..` taken
 * from where a link leads, and the parts not made yet kept as written. */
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
        const stat = fs.lstatSync(next, { throwIfNoEntry: false });
        if (!stat?.isSymbolicLink()) {
            real = next;
            continue;
        }
        if (++links > MAX_LINKS) throw new Error(`${folder}: more than ${MAX_LINKS} links`);
        const target = fs.readlinkSync(next);
        if (path.isAbsolute(target)) real = '/';
        pending.unshift(...target.split('/').filter(p => p !== '' && p !== '.'));
    }
    return real;
}

/** The library paths in Steam's `libraryfolders.vdf` (a KeyValues text file). */
export function steamLibraryPaths(vdf: string): string[] {
    return [...vdf.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/g)].map(m =>
        (m[1] ?? '').replace(/\\(.)/g, '$1'),
    );
}

/* Steam keeps the list in steamapps/ (and in config/ in older clients); no Steam, no list */
function vdfLibraries(install: string): string[] {
    return ['steamapps', 'config']
        .map(d => path.join(install, d, 'libraryfolders.vdf'))
        .filter(f => fs.existsSync(f))
        .flatMap(f => steamLibraryPaths(fs.readFileSync(f, 'utf8')));
}

/** The game folders and Steam libraries on this PC, every one resolved; a game folder that
 * leads to the home folder or a refused one is dropped, not trusted. */
export function gameFolderRoots(homeDir: string): GameFolderRoots {
    const home = realFolder(homeDir);
    const installs = STEAM_INSTALLS_IN_HOME.map(s => path.join(home, s));
    const libraries = [...installs, ...installs.flatMap(vdfLibraries)].map(realFolder);
    const folders = GAME_FOLDERS_IN_HOME.map(f => realFolder(path.join(home, f)));
    return {
        home,
        folders: [...new Set(folders)].filter(f => forbiddenFolderProblem(f, home) === null),
        steamLibraries: [...new Set(libraries)],
    };
}

/** A manifest's `~/...` folder as an absolute path in `home`. */
export const expandHome = (folder: string, home: string): string =>
    path.join(home, folder.slice(2));

/* `~/...` again, as the player reads it */
const tilde = (folder: string, home: string): string =>
    isWithin(folder, home) ? `~${folder.slice(home.length)}` : folder;

/** Why a plugin may not read a manifest folder (`~/...`) or the subfolders it names in it, in
 * the player's words (SETTINGS-43), or null. */
export function inputFolderProblem(
    folder: string,
    subfolders: readonly string[],
    roots: GameFolderRoots,
): string | null {
    const dir = expandHome(folder, roots.home);
    for (const asked of [dir, ...subfolders.map(s => path.join(dir, s))]) {
        let real: string;
        try {
            real = realFolder(asked);
        } catch (e) {
            /* a loop of links: refused, with the reason */
            return `asks to read ${tilde(asked, roots.home)}: ${e instanceof Error ? e.message : String(e)}`;
        }
        const problem = gameFolderProblem(real, roots);
        if (!problem) continue;
        const via = real === asked ? '' : `, a link to ${tilde(real, roots.home)}`;
        return `asks to read ${tilde(asked, roots.home)}${via}: ${problem}`;
    }
    return null;
}

/** Why a plugin may not load for the folders its manifest asks to read, or null. */
export function pluginFolderProblem(
    manifest: PluginManifest,
    roots: GameFolderRoots,
): string | null {
    for (const input of manifest.games.flatMap(g => g.inputs)) {
        for (const folder of input.folders) {
            const problem = inputFolderProblem(folder, input.subfolders ?? [], roots);
            if (problem) return problem;
        }
    }
    return null;
}
