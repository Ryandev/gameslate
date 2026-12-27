import fs from 'node:fs';
import path from 'node:path';
import { STORAGE_GAME_ID, type StorageResponse } from '@gameslate/sdk';
import debug from 'debug';
import { DATA_FOLDERS, folderBytes, inside } from '../cli/uninstall.js';
import type { Route } from './routes.js';

const log = debug('gameslate:storage');

/*
 * Settings → Storage (SETTINGS-410 to 414): GET /api/storage, for a paired device or the PC.
 * Read-only, and only numbers and plain game ids leave: no path, no file name, nothing a plugin
 * wrote (a folder whose name isn't a plain id is counted, never named).
 */

export interface StorageDeps {
    home: string;
    /** where map builds go, one folder per game id: absent in a daemon given none */
    localAssetsDir: string | undefined;
}

/** The folder's entries; none before any map is built (the folder isn't made yet). */
function entriesOf(dir: string): fs.Dirent[] {
    try {
        return fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
        if (typeof e === 'object' && e !== null && 'code' in e && e.code === 'ENOENT') {
            /* Recovered: no map has been built yet, so there are no games to list. */
            return [];
        }
        throw e;
    }
}

/** Each game with built maps, largest first (ties by id, so the order is stable). */
function mapsBuilt(dir: string): StorageResponse['maps'] {
    const maps = entriesOf(dir)
        .filter(entry => entry.isDirectory() && STORAGE_GAME_ID.test(entry.name))
        .map(entry => ({ gameId: entry.name, bytes: folderBytes(path.join(dir, entry.name)) }))
        .filter(map => map.bytes > 0);
    return maps.sort((a, b) => b.bytes - a.bytes || a.gameId.localeCompare(b.gameId));
}

/** GameSlate's own folders: the data folders under the home folder (the uninstaller's list) and
 * a map builds folder an environment setting moved outside them. */
function totalBytes(deps: StorageDeps): number {
    const roots = DATA_FOLDERS.map(parts => path.join(deps.home, ...parts));
    const { localAssetsDir } = deps;
    const moved =
        localAssetsDir !== undefined && !roots.some(root => inside(localAssetsDir, root))
            ? [localAssetsDir]
            : [];
    return [...roots, ...moved].reduce((sum, dir) => sum + folderBytes(dir), 0);
}

function readStorage(deps: StorageDeps): StorageResponse {
    const { localAssetsDir } = deps;
    const maps = localAssetsDir === undefined ? [] : mapsBuilt(localAssetsDir);
    return { totalBytes: totalBytes(deps), maps };
}

export function storageRoutes(deps: StorageDeps): Route[] {
    return [
        {
            method: 'GET',
            path: '/api/storage',
            who: 'paired',
            handle: (_req, res) => {
                const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
                try {
                    const body = readStorage(deps);
                    res.writeHead(200, headers);
                    res.end(JSON.stringify(body));
                } catch (e) {
                    /* Reported: answers 500 with fixed words (the error's text holds paths) and logs it. */
                    log('storage could not be read: %s', String(e));
                    res.writeHead(500, headers);
                    res.end(JSON.stringify({ error: "the PC couldn't read its own folders" }));
                }
            },
        },
    ];
}
