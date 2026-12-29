import { z } from 'zod';
import { ProgramSystemSchema } from './plugin-package/program-system.js';

/*
 * A game found in a version no plugin has checked (docs/specs/shell.md, SHELL-32 to 39): what the
 * screen says about it. Every field is the core's own or a plain token: the game's name is the
 * title in the listing of the plugin the core pins, the versions are its listing's labels, the
 * link is built from the core's pinned plugin list, and the build id is the one the core read
 * from the program. A word a plugin's code gave while running is never in it.
 */

/** A version a plugin's listing says it reads ("9.1.2", "v1.0", "NTSC-U"): one short plain token,
 * so a label can't carry a sentence, markup or a link to the player's screen. */
export const BuildVersionSchema = z
    .string()
    .regex(
        /^[0-9A-Za-z][0-9A-Za-z._+-]{0,23}$/,
        'a version label: up to 24 letters, digits, ".", "_", "+" or "-"',
    );

/** The most version labels the screen lists. */
export const MAX_WORKING_VERSIONS = 12;

export const UnsupportedVersionSchema = z
    .object({
        /** the game's title as the core's own listing gives it; null when the core lists none */
        game: z.string().min(1).max(300).nullable(),
        /** the versions the plugin's listing says work, none made up */
        works: z.array(BuildVersionSchema).max(MAX_WORKING_VERSIONS),
        /** the plugin's issues page on GitHub, from the core's pinned list; null when not listed */
        supportUrl: z
            .string()
            .regex(/^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/issues$/)
            .nullable(),
        /** the build id the core read, for a problem report; null when none could be read */
        buildId: z
            .string()
            .regex(/^[A-Za-z0-9._-]{1,128}$/)
            .nullable(),
        /** the system whose version of the game the plugin's listing names a program for, when
         * the version found is the other system's (SHELL-72); absent otherwise */
        useVersion: ProgramSystemSchema.optional(),
    })
    .strict();
export type UnsupportedVersion = z.infer<typeof UnsupportedVersionSchema>;
