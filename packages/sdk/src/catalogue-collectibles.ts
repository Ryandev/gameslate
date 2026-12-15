import type { Catalogue } from './catalogue.js';

/** A collectible set with nothing to list, and an entry needing an item the catalogue lacks (ITEMS-27). */
export function collectibleProblems(cat: Catalogue, items: ReadonlySet<string>): string[] {
    return cat.collectibles.flatMap(set => [
        ...(!set.entries && !set.localSource
            ? [`collectibles ${set.id}: needs entries or a localSource`]
            : []),
        ...(set.entries ?? []).flatMap(e =>
            (e.needItems ?? [])
                .filter(x => !items.has(x))
                .map(id => `collectibles ${set.id}/${e.id}: needItems: unknown item "${id}"`),
        ),
    ]);
}
