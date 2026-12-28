import fs from 'node:fs';
import path from 'node:path';
import { STORAGE_GAME_ID } from '@gameslate/sdk';
import { folderBytes } from '../cli/uninstall.js';
import { replaceFile, type ReplaceIo } from '../config/replace-file.js';
import { lastRunOf, recordEnded, type AssetCode } from '../assets/build-record.js';
import { codeOf, LEFTOVER_PREFIX, removeTree } from './delete-leftovers.js';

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
    /** where a removal that stopped is said (no path in the line) */
    log: (line: string) => void;
}

/** Why a delete didn't happen, or how much it freed. `leftover`: the maps went, but the renamed
 * folder couldn't be removed all the way yet (SETTINGS-722). */
export type DeleteMapsAnswer =
    | { kind: 'deleted'; freedBytes: number; leftover?: true }
    | { kind: 'not-an-id' | 'nothing-built' | 'building' | 'deleting' | 'not-a-folder' };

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

/* What an earlier delete left, if it stopped half way: a folder removed whole, anything else (it
 * isn't ours) as the entry it is. */
async function clearLeftover(mapsDir: string, name: string): Promise<void> {
    const entry = await folderEntry(mapsDir, name);
    if (entry === undefined) return;
    const full = path.join(mapsDir, name);
    if (entry.isDirectory()) await removeTree(full);
    else await fs.promises.unlink(full);
}

/* Removes the renamed folder; false when it couldn't be removed all the way (SETTINGS-722). */
async function removeLeftover(
    leftover: string,
    gameId: string,
    log: (line: string) => void,
): Promise<boolean> {
    try {
        await removeTree(leftover);
        return true;
    } catch (e) {
        /* Reported: the maps are gone, so the answer says `leftover` (the popup shows it) and this
         * logs the code; the next delete or the next start (SETTINGS-721) clears the folder. */
        log(`[maps] could not remove all of ${gameId}'s old maps yet: ${String(codeOf(e))}`);
        return false;
    }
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
 * half way leaves the maps gone and a leftover the next delete or start clears, never maps half removed under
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
    let removed = false;
    try {
        if (code !== null) recordEnded(dir, 'cancelled', code);
        removed = await removeLeftover(leftover, gameId, deps.log);
    } finally {
        deps.onDeleted(gameId);
    }
    const freedBytes = before - (await folderBytes(dir)) - (await folderBytes(leftover));
    return removed
        ? { kind: 'deleted', freedBytes }
        : { kind: 'deleted', freedBytes, leftover: true };
}
