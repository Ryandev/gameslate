import { z } from 'zod';
import { PinCategorySchema } from '../catalogue/pin-categories-schema.js';
import { SOURCE_FACTS_LIMITS } from '../sandbox-protocol.js';
import { SourceFactsShape } from '../sandbox-protocol-schema.js';
import { FileName, Sha256Schema } from './file-name.js';

/*
 * Why a manifest's `code` and `live` don't make a plugin of one kind (GAMECODE-01, 03, 04). Apart
 * from manifest.ts, which they would only make longer, and with no runtime import of it.
 */

/**
 * A game's own file of live code, written by `mabel-plugin build`, never by hand (GAMECODE-01): its
 * name and hash, and the facts the core needs before it runs it: what its sources say of the
 * programs and builds they read (the readers find a running game by them), and the pin categories
 * its pack declares (map jobs check pins against them). What the file describes when it is opened
 * must equal them (GAMECODE-11).
 */
export const LiveFileSchema = z
    .object({
        file: FileName,
        sha256: Sha256Schema,
        sources: z.array(SourceFactsShape).max(SOURCE_FACTS_LIMITS.sourcesPerGame),
        pinCategories: z.array(PinCategorySchema).max(200),
    })
    .strict();
export type LiveFile = z.infer<typeof LiveFileSchema>;
