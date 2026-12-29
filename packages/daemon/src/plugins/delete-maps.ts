import fs from 'node:fs';
import path from 'node:path';
import { STORAGE_GAME_ID } from '@gameslate/sdk';
import { folderBytes } from '../cli/uninstall.js';
import { replaceFile, type ReplaceIo } from '../config/replace-file.js';
import { lastRunOf, recordEnded, type AssetCode } from '../assets/build-record.js';

/*
 * Delete a game's built maps (SETTINGS-690 to 695, 711, 712). The only thing removed is the folder
 * GameSlate built for one game, inside the maps folder: the id is matched against the names found
 * there and never joined into a path, and no link is followed.
 */

export interface DeleteMapsDeps {
    /** where map builds go, one folder per game id */
    mapsDir: string;
    /** Claims the game for the delete, in the same tick as asking whether its build is running here:
     * the way to say the delete is over, or why not (SETTINGS-714). */
    begin: (gameId: string) => 'building' | 'deleting' | (() => void);
    /** the asset code installed for the game; null when no plugin builds it now */
    installedCode: (gameId: string) => AssetCode | null;
    /** something of the game's maps went: screens reload them and Storage forgets its answer */
    onDeleted: (gameId: string) => void;
    /** how the folder's rename waits out a file Windows holds open; the short waits when absent */
    renameIo?: ReplaceIo;
}

/** Why a delete didn't happen, or how much it freed. */
export type DeleteMapsAnswer =
    | { kind: 'deleted'; freedBytes: number }
    | { kind: 'not-an-id' | 'nothing-built' | 'building' | 'deleting' | 'not-a-folder' };

const codeOf = (e: unknown) => (typeof e === 'object' && e !== null && 'code' in e ? e.code : null);

/* Removes `dir` and all under it. An entry that is a link (a file's or a folder's) is unlinked as a
 * link: what it points at is never read or removed, since `Dirent` says what the entry itself is. */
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

/* The folder a game's maps are moved to before they are removed: a name no game id can match (an id
 * starts with a letter or digit), so Storage and a build never take it for a game's own. */
const LEFTOVER_PREFIX = '.deleting-';

/* What an earlier delete left, if it stopped half way: a folder removed whole, anything else (it
 * isn't ours) as the entry it is. */
async function clearLeftover(mapsDir: string, name: string): Promise<void> {
    const entry = await folderEntry(mapsDir, name);
    if (entry === undefined) return;
    const full = path.join(mapsDir, name);
    if (entry.isDirectory()) await removeTree(full);
    else await fs.promises.unlink(full);
}

export async function deleteMaps(deps: DeleteMapsDeps, gameId: string): Promise<DeleteMapsAnswer> {
    if (!STORAGE_GAME_ID.test(gameId)) return { kind: 'not-an-id' };
    const claimed = deps.begin(gameId);
    if (typeof claimed === 'string') return { kind: claimed };
    try {
        return await deleteClaimed(deps, gameId);
    } finally {
        claimed();
    }
}

/* In one step the maps leave the game's folder (a rename: refused whole, so a refusal changed
 * nothing), the player's no is written in the fresh folder, and only then are the parts removed. A stop
 * half way leaves the maps gone and a leftover the next delete clears, never maps half removed under
 * a record that says they are built (SETTINGS-715). */
async function deleteClaimed(deps: DeleteMapsDeps, gameId: string): Promise<DeleteMapsAnswer> {
    const entry = await folderEntry(deps.mapsDir, gameId);
    if (entry === undefined) return { kind: 'nothing-built' };
    /* a link or a file in the folder's place is not GameSlate's own: left as it is */
    if (!entry.isDirectory()) return { kind: 'not-a-folder' };
    const dir = path.join(deps.mapsDir, entry.name);
    if (lastRunOf(dir)?.runningElsewhere === true) return { kind: 'building' };
    const leftoverName = `${LEFTOVER_PREFIX}${gameId}`;
    await clearLeftover(deps.mapsDir, leftoverName);
    const before = await folderBytes(dir);
    /* the player's no, kept as a cancelled build is (MAP-81): the PC doesn't build it on launch */
    const code = deps.installedCode(gameId);
    const leftover = path.join(deps.mapsDir, leftoverName);
    replaceFile(dir, leftover, deps.renameIo);
    try {
        if (code !== null) recordEnded(dir, 'cancelled', code);
        await removeTree(leftover);
    } finally {
        deps.onDeleted(gameId);
    }
    return { kind: 'deleted', freedBytes: before - (await folderBytes(dir)) };
}
