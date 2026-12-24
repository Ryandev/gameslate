/* What a run does about the image format of what an earlier run left (MAP-117, MAP-118) and how it
 * says a failure (MAP-119): kept apart from job.ts, which is the run itself. */

type ImageFormat = 'png' | 'webp';

/** The format a stamp's files are in, from their extensions under the picture folders. */
export function filesFormat(files: readonly string[]): ImageFormat | null {
    const ext = files.find(f => /^(atlases|maps|icons|actors|meshes)\/.+\.(png|webp)$/.test(f));
    if (ext === undefined) return null;
    return ext.endsWith('.png') ? 'png' : 'webp';
}

/** The kept parts whose pictures are in another format than the one this run's code writes: they
 * are built again (MAP-118). None before the run has written a picture, as there is no format yet. */
export function partsInOtherFormat<T extends { id: string }>(
    format: ImageFormat | null,
    kept: readonly T[],
    filesOf: (id: string) => readonly string[],
): T[] {
    if (format === null) return [];
    return kept.filter(a => {
        const had = filesFormat(filesOf(a.id));
        return had !== null && had !== format;
    });
}

/** The line the log carries for a failed build: the first part's reason and how many others
 * failed (MAP-119). */
export function failureLine(
    gameId: string,
    first: { label: string; error: string } | undefined,
    failed: number,
): string {
    const why = first ? `${first.label}: ${first.error}` : 'a part failed';
    const others = failed - 1;
    return `build of ${gameId} failed: ${why}${others > 0 ? ` (and ${others} more)` : ''}; the maps shown are the earlier ones`;
}
