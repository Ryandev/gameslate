import { z } from 'zod';

/*
 * What a plugin reads, folder by folder, for a page to draw (docs/specs/plugin-files.md, FILES-34 to
 * 37): the folder and the pattern's folder part apart, so no page has to take a sentence to pieces.
 */

/** One folder files are read from: a manifest's folder (or one the player agreed to), or a
 * subfolder of it that a pattern names. */
export const ReadPlaceSchema = z.object({
    /** the folder as the manifest writes it (`~/…`), or an agreed folder's own name, which carries
     * no path; its permission is this folder's, whatever `sub` is (SETTINGS-858) */
    folder: z.string(),
    /** how a screen names a folder the player agreed to (GAMEDIR-07) */
    shown: z.string().optional(),
    /** the pattern's folder part: a subfolder's name, `*` for each folder inside, null for the
     * folder itself */
    sub: z.string().nullable(),
    /** the file part of each pattern read there, as the manifest writes it */
    files: z.array(z.string()),
    /** whether the PC found this very folder (for `*`, the folder it looks inside); absent when it
     * has not looked, which is not "missing" (FILES-37) */
    here: z.boolean().optional(),
    /** why the player's answers keep maps from being built from it, now or when it appears (FILES-41):
     * its `folder` is switched off (by any name, or the game's maps held), or only the `game` is */
    blocked: z.enum(['folder', 'game']).optional(),
    /** a folder that `*` reaches inside this one is switched off, and isn't read (FILES-43) */
    offInside: z.literal(true).optional(),
    /** why no map is built from a folder that is here (FILES-39): the PC found nothing in it to
     * read, or `other` (refused by the folder rule, or it can't be opened). On a subfolder that is
     * not here, `other`: the folder it would be in is refused, so it isn't read when it appears */
    unused: z.enum(['empty', 'other']).optional(),
});
export type ReadPlace = z.infer<typeof ReadPlaceSchema>;
