import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { guard, STATE_LIMITS, type LocationNames } from '@gameslate/sdk';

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

function readNames(file: string, bytes: number): LocationNames {
    guard(
        bytes <= LOCATION_MANIFEST_MAX_BYTES,
        `${file} is ${bytes} bytes, over the ${LOCATION_MANIFEST_MAX_BYTES} bytes names are read from`,
    );
    let json: unknown;
    try {
        json = JSON.parse(fs.readFileSync(file, 'utf8'));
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
    return gameId => {
        const file = path.join(localAssetsDir, gameId, 'manifest.json');
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (!stat) {
            cache.delete(gameId);
            return {};
        }
        const signature = `${stat.size}:${stat.mtimeMs}`;
        let entry = cache.get(gameId);
        if (entry?.signature !== signature) {
            entry = { signature, outcome: outcomeOf(file, stat.size) };
            cache.set(gameId, entry);
            if (entry.outcome.problem) log(`[names] ${gameId}: ${entry.outcome.problem}`);
        }
        return entry.outcome.names;
    };
}

function outcomeOf(file: string, bytes: number): Outcome {
    try {
        return { names: readNames(file, bytes), problem: null };
    } catch (e) {
        /* Recovered: a manifest with no usable names gives none, and the caller logs why; the
         * list shows its ids */
        return { names: {}, problem: e instanceof Error ? e.message : String(e) };
    }
}
