/* What a run does about the image format of what an earlier run left (MAP-117, MAP-118) and how it
 * says a failure (MAP-119): kept apart from job.ts, which is the run itself. */

import fs from 'node:fs';
import path from 'node:path';
import { ASSETS_MANIFEST, MANIFEST } from './writer.js';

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
    failures: readonly { label: string; error: string }[],
    result: { failed: number; built: number },
    hadMaps: boolean,
): string {
    const [first] = failures;
    const why = first ? `${first.label}: ${first.error}` : 'a part failed';
    const others = result.failed - 1;
    /* the earlier maps are what is shown only if this build made none of its own */
    const shown = hadMaps && result.built === 0 ? '; the maps shown are the earlier ones' : '';
    return `build of ${gameId} failed: ${why}${others > 0 ? ` (and ${others} more)` : ''}${shown}`;
}

/** The parts to build again once this run's format is known: the kept ones, and those built
 * before it (a mesh linking a kept atlas) whose pictures are in the other format (MAP-118). */
export function partsToRedo<T extends { id: string }>(
    format: ImageFormat | null,
    parts: { kept: readonly T[]; built: readonly T[] },
    filesOf: (id: string) => readonly string[],
): T[] {
    return [
        ...partsInOtherFormat(format, parts.kept, filesOf),
        ...partsInOtherFormat(format, parts.built, filesOf),
    ];
}

/* whether a file is there; only its absence is no, anything else (no permission) throws */
function isThere(file: string): boolean {
    try {
        fs.statSync(file);
        return true;
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return false;
        throw e;
    }
}

/** whether an earlier build left maps in the folder */
export const hasMaps = (outDir: string) =>
    [MANIFEST, ASSETS_MANIFEST].some(f => isThere(path.join(outDir, f)));
