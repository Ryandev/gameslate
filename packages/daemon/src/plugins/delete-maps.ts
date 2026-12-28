import fs from 'node:fs';
import path from 'node:path';
import { STORAGE_GAME_ID } from '@gameslate/sdk';
import { folderBytes } from '../cli/uninstall.js';
import { lastRunOf, recordEnded, type AssetCode } from '../assets/build-record.js';

/*
 * Delete a game's built maps (SETTINGS-690 to 695). The only thing removed is the folder GameSlate
 * built for one game, inside the maps folder: the id is matched against the names found there and
 * never joined into a path, and no link is followed.
 */

export interface DeleteMapsDeps {
    /** where map builds go, one folder per game id */
    mapsDir: string;
    /** the game whose build is running in this daemon, or null */
    buildingGame: () => string | null;
    /** the asset code installed for the game; null when no plugin builds it now */
    installedCode: (gameId: string) => AssetCode | null;
}

/** Why a delete didn't happen, or how much it freed. */
export type DeleteMapsAnswer =
    | { kind: 'deleted'; freedBytes: number }
    | { kind: 'not-an-id' | 'nothing-built' | 'building' | 'not-a-folder' };

const codeOf = (e: unknown) => (typeof e === 'object' && e !== null && 'code' in e ? e.code : null);

/* Removes `dir` and all under it. An entry that is a link (a file's or a folder's) is unlinked as
 * a link: what it points at is never read or removed, since `Dirent` says what the entry itself is. */
async function removeTree(dir: string): Promise<void> {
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

/** The folder under `mapsDir` named `gameId`, as an entry the folder itself lists: undefined when
 * there is none. */
async function folderEntry(mapsDir: string, gameId: string): Promise<fs.Dirent | undefined> {
    try {
        const entries = await fs.promises.readdir(mapsDir, { withFileTypes: true });
        return entries.find(e => e.name === gameId);
    } catch (e) {
        /* Recovered: no map has been built yet, so the maps folder isn't made and nothing is there */
        if (codeOf(e) === 'ENOENT') return undefined;
        throw e;
    }
}

export async function deleteMaps(deps: DeleteMapsDeps, gameId: string): Promise<DeleteMapsAnswer> {
    if (!STORAGE_GAME_ID.test(gameId)) return { kind: 'not-an-id' };
    const entry = await folderEntry(deps.mapsDir, gameId);
    if (entry === undefined) return { kind: 'nothing-built' };
    /* a link or a file in the folder's place is not GameSlate's own: left as it is */
    if (!entry.isDirectory()) return { kind: 'not-a-folder' };
    const dir = path.join(deps.mapsDir, entry.name);
    if (deps.buildingGame() === gameId || lastRunOf(dir)?.runningElsewhere === true)
        return { kind: 'building' };
    const before = await folderBytes(dir);
    await removeTree(dir);
    /* the player's no, kept as a cancelled build is (MAP-81): the PC doesn't build it on launch */
    const code = deps.installedCode(gameId);
    if (code !== null) recordEnded(dir, 'cancelled', code);
    return { kind: 'deleted', freedBytes: before - (await folderBytes(dir)) };
}
