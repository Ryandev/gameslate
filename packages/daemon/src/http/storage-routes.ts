import fs from 'node:fs';
import path from 'node:path';
import { STORAGE_GAME_ID, type StorageResponse } from '@gameslate/sdk';
import { monotonicMs } from '@gameslate/sources';
import debug from 'debug';
import { DATA_FOLDERS, folderBytes, inside, newFolderWalk } from '../cli/uninstall.js';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import type { Route } from './routes.js';

const log = debug('gameslate:storage');

/*
 * Settings → Storage (SETTINGS-410 to 414): GET /api/storage, for a paired device or the PC.
 * Read-only, and only numbers and plain game ids leave: no path, no file name, nothing a plugin
 * wrote (a folder whose name isn't a plain id is counted, never named). One asynchronous walk of
 * the folders answers both numbers, and requests share it for a short while, so asking again and
 * again (a page on another site can) costs one walk, never one each.
 */

export interface StorageDeps {
    home: string;
    /** where map builds go, one folder per game id: absent in a daemon given none */
    localAssetsDir: string | undefined;
    /** the clock the answer's age is read from; the monotonic one when absent */
    now?: () => number;
}

/** How long an answer is kept and shared. */
export const STORAGE_KEEP_MS = 10_000;

/** The folder's entries; none before any map is built (the folder isn't made yet). */
async function entriesOf(dir: string): Promise<fs.Dirent[]> {
    try {
        return await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (e) {
        if (typeof e === 'object' && e !== null && 'code' in e && e.code === 'ENOENT') {
            /* Recovered: no map has been built yet, so there are no games to list. */
            return [];
        }
        throw e;
    }
}

/** Both numbers from one walk: each game's folder first (hard links counted once across them),
 * then the rest of GameSlate's folders, skipping what the games' walks already covered. */
async function readStorage(deps: StorageDeps): Promise<StorageResponse> {
    const { home, localAssetsDir } = deps;
    const walk = newFolderWalk();
    const maps: StorageResponse['maps'] = [];
    let total = 0;
    if (localAssetsDir !== undefined) {
        for (const entry of await entriesOf(localAssetsDir)) {
            if (!entry.isDirectory() || !STORAGE_GAME_ID.test(entry.name)) continue;
            const bytes = await folderBytes(path.join(localAssetsDir, entry.name), walk);
            total += bytes;
            if (bytes > 0) maps.push({ gameId: entry.name, bytes });
        }
    }
    const roots = DATA_FOLDERS.map(parts => path.join(home, ...parts));
    const moved =
        localAssetsDir !== undefined && !roots.some(root => inside(localAssetsDir, root))
            ? [localAssetsDir]
            : [];
    for (const dir of [...roots, ...moved]) total += await folderBytes(dir, walk);
    maps.sort((a, b) => b.bytes - a.bytes || a.gameId.localeCompare(b.gameId));
    return { totalBytes: total, maps };
}

/* Kept across requests: the route table is built per request, so this lives here. */
const kept = new Map<string, { at: number; answer: Promise<StorageResponse> }>();

/** Forgets the kept answer, so the next ask walks again: a delete of maps changes what it says (SETTINGS-694). */
export function forgetStorage(): void {
    kept.clear();
}

function sharedStorage(deps: StorageDeps): Promise<StorageResponse> {
    const now = (deps.now ?? monotonicMs)();
    const key = `${deps.home}\0${deps.localAssetsDir ?? ''}`;
    const held = kept.get(key);
    if (held !== undefined && now - held.at < STORAGE_KEEP_MS) return held.answer;
    const answer = readStorage(deps);
    const entry = { at: now, answer };
    kept.set(key, entry);
    /* a failed walk isn't kept: the next ask walks again */
    answer.catch(() => {
        if (kept.get(key) === entry) kept.delete(key);
    });
    return answer;
}

export function storageRoutes(deps: StorageDeps): Route[] {
    return [
        {
            method: 'GET',
            path: '/api/storage',
            who: 'paired',
            handle: (req, res) => {
                const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
                if (!fromOwnPage(req)) {
                    res.writeHead(403, headers);
                    res.end(JSON.stringify({ error: CROSS_ORIGIN }));
                    return;
                }
                sharedStorage(deps).then(
                    body => {
                        res.writeHead(200, headers);
                        res.end(JSON.stringify(body));
                    },
                    (e: unknown) => {
                        /* Reported: answers 500 with fixed words (the error's text holds paths) and logs it. */
                        log('storage could not be read: %s', String(e));
                        res.writeHead(500, headers);
                        res.end(JSON.stringify({ error: "the PC couldn't read its own folders" }));
                    },
                );
            },
        },
    ];
}
