import type { Catalogue, CollectibleEntry } from './catalogue.js';

/* a fact the row would draw as a label with nothing after it (ITEMS-32) */
const blankFacts = (e: CollectibleEntry): string[] =>
    (['where', 'reward'] as const).filter(f => e[f]?.trim() === '');

/** A collectible set with nothing to list, an entry needing an item the catalogue lacks (ITEMS-27),
 * and a where or reward with no words in it (ITEMS-32). */
export function collectibleProblems(cat: Catalogue, items: ReadonlySet<string>): string[] {
    return cat.collectibles.flatMap(set => [
        ...(!set.entries && !set.localSource
            ? [`collectibles ${set.id}: needs entries or a localSource`]
            : []),
        ...(set.entries ?? []).flatMap(e => [
            ...(e.needItems ?? [])
                .filter(x => !items.has(x))
                .map(id => `collectibles ${set.id}/${e.id}: needItems: unknown item "${id}"`),
            ...blankFacts(e).map(f => `collectibles ${set.id}/${e.id}: ${f} is blank`),
        ]),
    ]);
}
