import { z } from 'zod';

/*
 * Settings → Storage (docs/specs/settings.md, SETTINGS-410 to 414): how much disk space GameSlate
 * uses on the PC, and each game's built maps. Sizes and game ids only: never a path, a file name
 * or text a plugin wrote.
 */

/** A game id as the PC lists it: plain characters, so nothing in it can be a path or markup. */
export const STORAGE_GAME_ID = /^[a-z0-9][a-z0-9._-]*$/i;

/** More games than any install holds: a bound on what the page will draw from one answer. */
export const MAX_STORAGE_GAMES = 1000;

const BytesSchema = z.number().int().nonnegative();

/** GET /api/storage, for a paired device or the PC. */
export const StorageResponseSchema = z
    .object({
        /** GameSlate's own folders (settings, notes, plugins, built maps); never a game's */
        totalBytes: BytesSchema,
        /** each game with built maps, largest first */
        maps: z
            .array(
                z
                    .object({ gameId: z.string().regex(STORAGE_GAME_ID), bytes: BytesSchema })
                    .strict(),
            )
            .max(MAX_STORAGE_GAMES),
    })
    .strict();
export type StorageResponse = z.infer<typeof StorageResponseSchema>;
