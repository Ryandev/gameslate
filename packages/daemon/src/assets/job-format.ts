/* What a run does about the image format of what an earlier run left (MAP-117, MAP-118) and how it
 * says a failure (MAP-119): kept apart from job.ts, which is the run itself. */

import fs from 'node:fs';
import path from 'node:path';
import { undeclaredPinCategories, type LocalManifest } from '@mabelguide/sdk';
import type { AssetJob, JobEvent, JobResult } from './job.js';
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

/** The `built` event of a part just stored: the places it wrote into the index (MAP-52) and how many
 * other things it listed (MAP-140). */
export function builtEvent(
    asset: { id: string; label: string },
    done: number,
    total: number,
    index: { locations: string[]; entries: readonly unknown[] },
) {
    return {
        kind: 'built' as const,
        id: asset.id,
        label: asset.label,
        done,
        total,
        locations: index.locations,
        entries: index.entries.length,
    };
}

/** Whether an event says the lists now name the places and pictures of the parts built, so screens
 * can draw them while the rest build (MAP-52, MAP-140, ASSETS-74). */
export function announcesAssets(e: JobEvent): boolean {
    return e.kind === 'listsWritten';
}

/** Undeclared categories in the written map, told apart by who built the pins: this plugin's
 * asset code points at its pack's catalogue; an earlier build's maps only need rebuilding. */
export function pinCategoryReport(
    job: Pick<AssetJob, 'gameId' | 'pinCategories'>,
    current: ReadonlySet<string>,
    written: LocalManifest,
): JobResult['undeclaredPinCategories'] {
    const { gameId, pinCategories } = job;
    const locations = Object.entries(written.locations);
    const part = (isCurrent: boolean) =>
        Object.fromEntries(locations.filter(([id]) => current.has(id) === isCurrent));
    return [
        ...undeclaredPinCategories(gameId, part(true), pinCategories).map(line => ({
            from: 'current' as const,
            line,
        })),
        ...undeclaredPinCategories(gameId, part(false), pinCategories).map(line => ({
            from: 'earlier build' as const,
            line: `${line}; in a map an earlier build left, which rebuilding it replaces`,
        })),
    ];
}

/** What a run has done before its first part. */
export const nothingBuilt = (): JobResult => ({
    built: 0,
    upToDate: 0,
    failed: 0,
    cancelled: false,
    undeclaredPinCategories: [],
});
