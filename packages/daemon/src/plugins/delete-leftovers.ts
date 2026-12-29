import fs from 'node:fs';
import path from 'node:path';
import { STORAGE_GAME_ID } from '@gameslate/sdk';

/*
 * What a delete of a game's maps moves aside before removing it, and the clearing of what an
 * interrupted one left (SETTINGS-715, 721). Only real folders of the exact name are removed, inside
 * the maps folder, and no link is followed.
 */

/* The name a game's maps are moved to before they are removed: no game id can match it (an id
 * starts with a letter or digit), so Storage and a build never take it for a game's own. */
export const LEFTOVER_PREFIX = '.deleting-';

export const codeOf = (e: unknown) =>
    typeof e === 'object' && e !== null && 'code' in e ? e.code : null;

/* Removes `dir` and all under it. An entry that is a link (a file's or a folder's) is unlinked as a
 * link: what it points at is never read or removed, since `Dirent` says what the entry itself is. */
export async function removeTree(dir: string): Promise<void> {
    for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            await removeTree(full);
            continue;
        }
        try {
            await fs.promises.unlink(full);
        } catch (e) {
            /* Recovered: a file that is already gone is what was asked for */
            if (codeOf(e) !== 'ENOENT') throw e;
        }
    }
    await fs.promises.rmdir(dir);
}

const isLeftoverName = (name: string): boolean =>
    name.startsWith(LEFTOVER_PREFIX) && STORAGE_GAME_ID.test(name.slice(LEFTOVER_PREFIX.length));

/** `clearDeleteLeftovers` as GameSlate starts: it runs on, and a failure to look is said, never a crash. */
export function clearLeftoversAtStart(mapsDir: string, log: (line: string) => void): void {
    clearDeleteLeftovers(mapsDir, log).catch((e: unknown) =>
        log(`[maps] could not look for old maps to remove: ${String(codeOf(e))}`),
    );
}

/** Removes every real `.deleting-<id>` folder in `mapsDir`, as GameSlate starts. A removal that
 * fails (a file held open) is logged without the path and the folder kept for the next start. */
export async function clearDeleteLeftovers(
    mapsDir: string,
    log: (line: string) => void,
): Promise<void> {
    let entries: fs.Dirent[];
    try {
        entries = await fs.promises.readdir(mapsDir, { withFileTypes: true });
    } catch (e) {
        /* Recovered: no map has been built yet, so there is no maps folder and nothing to clear */
        if (codeOf(e) === 'ENOENT') return;
        throw e;
    }
    for (const entry of entries) {
        if (!entry.isDirectory() || !isLeftoverName(entry.name)) continue;
        try {
            await removeTree(path.join(mapsDir, entry.name));
        } catch (e) {
            /* Reported: logged by name and code, and the folder is kept for the next start */
            log(`[maps] could not remove ${entry.name} yet: ${String(codeOf(e))}`);
        }
    }
}
