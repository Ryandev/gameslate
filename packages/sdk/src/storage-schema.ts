import { z } from 'zod';
import { MAX_STORAGE_GAMES, STORAGE_GAME_ID } from './storage.js';

const BytesSchema = z.number().int().nonnegative();

/** GET /api/storage, for a paired device or the PC. */
export const StorageResponseSchema = z
    .object({
        /** Mabel's own folders (settings, notes, plugins, built maps); never a game's */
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
