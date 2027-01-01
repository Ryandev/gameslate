import { z } from 'zod';
import { MAX_FOLDER_CHARS, MAX_PATTERN_CHARS } from './files.js';
import { ReadPlaceSchema } from './read-places-schema.js';

/*
 * What a plugin reads, in Mabel's own words (FILES-06..10, docs/specs/plugin-files.md): each
 * folder its manifest names with every pattern it pairs there (a grant), and one line per folder
 * for the player. Built from the declaration alone: a location's `label` is the plugin's text and
 * never part of them.
 */

/** One folder and one pattern a manifest pairs (FILES-07): what the player accepts. */
export const FileGrantSchema = z.object({
    folder: z.string().max(MAX_FOLDER_CHARS),
    pattern: z.string().max(MAX_PATTERN_CHARS),
    /* set on a pattern whose folder part is a star, once the star reaches names with spaces and
     * brackets (FILES-27): a yes recorded without it was given for the narrower reach and is
     * asked again (FILES-29) */
    folderNames: z.literal('wide').optional(),
});
export type FileGrant = z.infer<typeof FileGrantSchema>;

/** One folder's line: the folder apart from the words, so a folder's text can't read as part of
 * them (FILES-06). */
export const FileLineSchema = z.object({ folder: z.string(), files: z.string() });
export type FileLine = z.infer<typeof FileLineSchema>;

/** What a page shows of a plugin's files: its lines, the grants they stand for (an accept sends
 * these back, FILES-08), and whether all are accepted. */
export const PluginFilesSchema = z.object({
    lines: z.array(FileLineSchema),
    grants: z.array(FileGrantSchema),
    accepted: z.boolean(),
    /** why the player's record of allowed files can't be read (a fixed sentence), or null:
     * while set, no build starts and no yes is taken (FILES-07) */
    problem: z.string().nullable(),
    /** the same, folder by folder, each marked with whether it is on this PC (FILES-34, 37), over all
     * the plugin's games and with the folders the player agreed to: what the pages draw */
    places: z.array(ReadPlaceSchema).optional(),
});
export type PluginFiles = z.infer<typeof PluginFilesSchema>;
