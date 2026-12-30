import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { guard, STATE_LIMITS, type LocationNames } from '@mabelguide/sdk';

/*
 * The names of a game's locations as the player's build gave them (`local-assets/<game>/
 * manifest.json`, the `name` of each location), handed to the pack's code so a list of levels can
 * say "MAP07: Name" as the Map does (MISSIONS-32). Only the names are read here: the manifest's
 * maps are checked where they are used (game-objectives.ts, the file routes). No manifest is the
 * normal state before the player's first build: no names, and the list keeps its ids.
 */

export type LocationNameSource = (gameId: string) => LocationNames;

/** No names for any game: the daemon's catalogue before plugins load, and tests. */
export const NO_LOCATION_NAMES: LocationNameSource = () => ({});

/* a name is a list row's text, so it is bounded like a mission label */
const NAME_MAX_CHARS = 200;

/* The manifest also holds the maps, so it is large; a file past this is refused unread (the largest
 * is a few MB: a 104-place build), so no name is lost to it in practice. */
export const LOCATION_MANIFEST_MAX_BYTES = 32 * 1024 * 1024;

/* the names cross into the sandbox on every views call, so there are at most as many as a record
 * of the state may have keys: past that the manifest gives no names, not the first few */
export const LOCATION_NAMES_MAX = STATE_LIMITS.recordKeys;

const NamesFileSchema = z.object({
    locations: z
        .record(
            z.string().max(STATE_LIMITS.idChars),
            z.object({ name: z.string().min(1).max(NAME_MAX_CHARS) }),
        )
        .refine(l => Object.keys(l).length <= LOCATION_NAMES_MAX, {
            message: `more than ${LOCATION_NAMES_MAX} locations`,
        }),
});

const READ_CHUNK_BYTES = 64 * 1024;

/* Reads at most the bound plus one byte from the descriptor that was measured, so a file that
 * grows after the fstat is refused instead of read whole. */
function readBounded(fd: number, file: string): string {
    const chunks: Buffer[] = [];
    let total = 0;
    while (total <= LOCATION_MANIFEST_MAX_BYTES) {
        const chunk = Buffer.alloc(
            Math.min(READ_CHUNK_BYTES, LOCATION_MANIFEST_MAX_BYTES + 1 - total),
        );
        const got = fs.readSync(fd, chunk, 0, chunk.length, null);
        if (got === 0) return Buffer.concat(chunks).toString('utf8');
        chunks.push(chunk.subarray(0, got));
        total += got;
    }
    throw new Error(`${file} is over the ${LOCATION_MANIFEST_MAX_BYTES} bytes names are read from`);
}

function readNames(fd: number, file: string, stat: fs.Stats): LocationNames {
    guard(stat.isFile(), `${file} is not a regular file`);
    guard(
        stat.size <= LOCATION_MANIFEST_MAX_BYTES,
        `${file} is ${stat.size} bytes, over the ${LOCATION_MANIFEST_MAX_BYTES} bytes names are read from`,
    );
    const text = readBounded(fd, file);
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch (e) {
        throw new Error(`${file} is not JSON (${e instanceof Error ? e.message : String(e)})`);
    }
    const parsed = NamesFileSchema.safeParse(json);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(
            `${file} has no usable names (${issue?.path.join('.')}: ${issue?.message})`,
        );
    }
    return Object.fromEntries(
        Object.entries(parsed.data.locations).map(([id, { name }]) => [id, name]),
    );
}

type Outcome = { names: LocationNames; problem: string | null };

type Opened =
    | { kind: 'absent' }
    | { kind: 'failed'; code: string; message: string }
    | { kind: 'open'; fd: number };

/* O_NONBLOCK so a FIFO put where the manifest goes opens at once and is refused as not a file,
 * instead of this call waiting for a writer. */
function openManifest(file: string): Opened {
    try {
        return {
            kind: 'open',
            fd: fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK),
        };
    } catch (e) {
        const code = e instanceof Error && 'code' in e ? e.code : undefined;
        if (code === 'ENOENT') return { kind: 'absent' };
        if (typeof code !== 'string') throw e;
        /* Recovered: a manifest that can't be opened (EACCES, ENOTDIR) gives no names and is
         * logged once; the list shows its ids */
        return { kind: 'failed', code, message: `${file} can't be opened (${code})` };
    }
}

function outcomeOf(fd: number, file: string, stat: fs.Stats): Outcome {
    try {
        return { names: readNames(fd, file, stat), problem: null };
    } catch (e) {
        /* Recovered: a manifest with no usable names gives none, and the caller logs why; the
         * list shows its ids */
        return { names: {}, problem: e instanceof Error ? e.message : String(e) };
    }
}

/**
 * Each game's location names under `localAssetsDir`, read again only when its manifest changes
 * (an extraction rewrites it). A manifest that can't be read gives no names and is logged once
 * through `log`: the names are a nicety on a list that is right without them, and the
 * manifest's own problem is reported where the maps are read.
 */
export function localLocationNames(
    localAssetsDir: string,
    log: (line: string) => void,
): LocationNameSource {
    const cache = new Map<string, { signature: string; outcome: Outcome }>();
    const remember = (gameId: string, signature: string, make: () => Outcome): LocationNames => {
        let entry = cache.get(gameId);
        if (entry?.signature !== signature) {
            entry = { signature, outcome: make() };
            cache.set(gameId, entry);
            if (entry.outcome.problem) log(`[names] ${gameId}: ${entry.outcome.problem}`);
        }
        return entry.outcome.names;
    };
    return gameId => {
        const file = path.join(localAssetsDir, gameId, 'manifest.json');
        const opened = openManifest(file);
        switch (opened.kind) {
            case 'absent':
                cache.delete(gameId);
                return {};
            case 'failed':
                return remember(gameId, `open:${opened.code}`, () => ({
                    names: {},
                    problem: opened.message,
                }));
            case 'open':
                try {
                    const stat = fs.fstatSync(opened.fd);
                    return remember(gameId, `${stat.size}:${stat.mtimeMs}`, () =>
                        outcomeOf(opened.fd, file, stat),
                    );
                } finally {
                    fs.closeSync(opened.fd);
                }
            default: {
                const unreachable: never = opened;
                return unreachable;
            }
        }
    };
}
