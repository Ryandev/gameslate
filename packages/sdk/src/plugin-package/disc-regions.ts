import type { DiscRegion } from './disc-regions-schema.js';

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

/** A region as the player's sentence says it: "this is the European disc". */
export const DISC_REGION_WORDS: Readonly<Record<DiscRegion, string>> = {
    US: 'US',
    Europe: 'European',
    Japan: 'Japanese',
    Australia: 'Australian',
    Korea: 'Korean',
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
