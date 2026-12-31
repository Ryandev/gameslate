import { z } from 'zod';

/*
 * The regions a disc comes in, and the serials a plugin lists for the discs of its game it
 * doesn't read (docs/specs/windows-installer.md, DISC-24). A plugin picks a region from this fixed
 * list and gives serials; the words a player reads about a region are the core's own, never the
 * plugin's.
 */

/** The sdk whose core first reads a game's `region` and `otherRegions`; an older core's strict
 * schema refuses the keys. Written before that version is out, like `MABEL_IMPORT_SDK`. */
export const DISC_REGION_SDK = '0.62.0';

export const DISC_REGIONS = ['US', 'Europe', 'Japan', 'Australia', 'Korea'] as const;
export const DiscRegionSchema = z.enum(DISC_REGIONS);
export type DiscRegion = z.infer<typeof DiscRegionSchema>;

/** A region as the player's sentence says it: "this is the European disc". */
export const DISC_REGION_WORDS: Readonly<Record<DiscRegion, string>> = {
    US: 'US',
    Europe: 'European',
    Japan: 'Japanese',
    Australia: 'Australian',
    Korea: 'Korean',
};

/** A disc's serial, as its platform reads it from the disc ("SLES-01041"). */
export const DiscSerialSchema = z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,32}$/, 'a disc serial: letters, digits, ".", "_" or "-"');

const OtherRegionSchema = z
    .object({ region: DiscRegionSchema, serials: z.array(DiscSerialSchema).min(1).max(64) })
    .strict();

/** The discs of other regions a plugin knows its game has, by serial: never a guess. */
export const OtherRegionDiscsSchema = z
    .array(OtherRegionSchema)
    .max(DISC_REGIONS.length)
    .refine(
        list => new Set(list.map(l => l.region)).size === list.length,
        'each region is listed once',
    );

/** A game's two keys (DISC-24): the region its discs are read from, and the serials of the discs of
 * other regions it knows the game has, so a core says "this is the European disc" only from a
 * serial listed here. */
export const DISC_REGION_FIELDS = {
    region: DiscRegionSchema.optional(),
    otherRegions: OtherRegionDiscsSchema.optional(),
};

/** What a manifest's games get wrong about their regions: a game listing other regions names the
 * region it reads, not among them, and the manifest's `minSdk` is one that reads either key
 * (`sdkReads`, the manifest's own verdict on it). */
export function discRegionIssues(
    games: ReadonlyArray<{
        region?: string | undefined;
        otherRegions?: ReadonlyArray<{ region: string }> | undefined;
    }>,
    sdkReads: boolean,
): Array<{ message: string; path: Array<string | number> }> {
    const issues = games.flatMap((g, i) =>
        g.otherRegions !== undefined &&
        (g.region === undefined || g.otherRegions.some(o => o.region === g.region))
            ? [
                  {
                      message: 'otherRegions needs the region it reads, and not among them',
                      path: ['games', i, 'region'],
                  },
              ]
            : [],
    );
    const used = games.some(g => g.region !== undefined || g.otherRegions !== undefined);
    if (used && !sdkReads)
        issues.push({
            message: `a game's region needs minSdk ${DISC_REGION_SDK} or later`,
            path: ['minSdk'],
        });
    return issues;
}
