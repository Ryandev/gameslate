import type { Catalogue } from './catalogue-schema.js';
import { entryFactProblems } from '../facts.js';

/** A collectible set with nothing to list, an entry needing an item the catalogue lacks (ITEMS-27),
 * a where or reward with no words in it (ITEMS-32), and reward tiers out of order (ITEMS-35). */
export function collectibleProblems(cat: Catalogue, items: ReadonlySet<string>): string[] {
    const sets = new Set(cat.collectibles.map(s => s.id));
    return cat.collectibles.flatMap(set => [
        ...(!set.entries && !set.localSource
            ? [`collectibles ${set.id}: needs entries or a localSource`]
            : []),
        ...(set.entries ?? []).flatMap(e => [
            ...(e.needItems ?? [])
                .filter(x => !items.has(x))
                .map(id => `collectibles ${set.id}/${e.id}: needItems: unknown item "${id}"`),
            ...(e.opens && !sets.has(e.opens.checklist)
                ? [`collectibles ${set.id}/${e.id}.opens: unknown checklist "${e.opens.checklist}"`]
                : []),
            ...entryFactProblems(`collectibles ${set.id}/${e.id}`, e),
        ]),
    ]);
}
