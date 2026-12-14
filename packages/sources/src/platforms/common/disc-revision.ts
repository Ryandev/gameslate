/*
 * A game on several discs has a build id per disc: `<game>.<version>` for its first, then
 * `.d<n>` for disc n (gamecube-disc.ts, dreamcast-disc.ts), each pinned by its own sha1.
 */

const DISC_SUFFIX = /\.d(\d{1,3})$/;

/* the disc a build id names: 1 when it has no `.d<n>` */
const discOf = (buildId: string) => Number(DISC_SUFFIX.exec(buildId)?.[1] ?? 1);

/**
 * What the player is told about a disc whose game (`gameId`, the part before the first dot) a
 * plugin verified at other builds; null when no plugin knows the game. Another version of the
 * same disc is an unverified revision; a disc the plugin has no build of is said to be that disc.
 */
export function unverifiedDiscRevision(
    gameId: string,
    buildId: string,
    verified: readonly string[],
): string | null {
    const known = verified.filter(id => id.startsWith(`${gameId}.`));
    if (known.length === 0) return null;
    const disc = discOf(buildId);
    return known.some(id => discOf(id) === disc)
        ? `${gameId} (buildId ${buildId} not in verified offset table)`
        : `${gameId} disc ${disc} (buildId ${buildId} not in verified offset table: its plugin verified other discs)`;
}
