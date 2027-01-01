import type { ReadPlace } from './read-places-schema.js';

const placeKey = (p: Pick<ReadPlace, 'folder' | 'sub'>): string =>
    JSON.stringify([p.folder, p.sub]);

/** Places with each folder once: the files of its copies together, found when any copy is. */
export function mergedPlaces(places: readonly ReadPlace[]): ReadPlace[] {
    const byKey = new Map<string, ReadPlace>();
    for (const place of places) {
        const had = byKey.get(placeKey(place));
        if (!had) {
            byKey.set(placeKey(place), place);
            continue;
        }
        const here = had.here === true || place.here === true ? true : (had.here ?? place.here);
        /* unused, or blocked, only when it is for every copy: a folder one game builds from is read */
        const { unused, blocked, ...rest } = had;
        byKey.set(placeKey(place), {
            ...rest,
            ...(unused !== undefined && place.unused !== undefined
                ? { unused: unused === place.unused ? unused : ('other' as const) }
                : {}),
            ...(blocked !== undefined && place.blocked !== undefined
                ? { blocked: blocked === place.blocked ? blocked : ('game' as const) }
                : {}),
            ...(place.offInside ? { offInside: place.offInside } : {}),
            files: [...new Set([...had.files, ...place.files])],
            ...(here === undefined ? {} : { here }),
        });
    }
    return [...byKey.values()];
}

/** The places some folder and pattern pairs read, in their order. */
export function readPlaces(
    grants: ReadonlyArray<{ folder: string; pattern: string }>,
): ReadPlace[] {
    return mergedPlaces(
        grants.map(({ folder, pattern }) => {
            const slash = pattern.indexOf('/');
            return {
                folder,
                sub: slash < 0 ? null : pattern.slice(0, slash),
                files: [pattern.slice(slash + 1)],
            };
        }),
    );
}
