import type {
    CollectibleEntry,
    CollectibleSet,
    FactLabels,
    GameState,
    Reward,
} from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { checklistRows } from './checklist-rows.js';
import { formatNeeds } from './common.js';

/*
 * ITEMS-106: a tapped Inventory tile shows the facts of the list row that has its id, so the player
 * needn't find it again among hundreds. The row's spoiler view is the list's own (checklistRows):
 * a row the level masks or withholds, or its `when` leaves out, gives nothing.
 */

export interface TileRowFacts {
    /** the list's `factLabels`: the words the lines stand under (ITEMS-105) */
    labels: FactLabels | undefined;
    where: string | undefined;
    needsText: string | null;
    needItems: readonly string[];
    reward: Reward | undefined;
}

export const hasFacts = (f: TileRowFacts): boolean =>
    Boolean(f.where) || f.needsText !== null || f.needItems.length > 0 || Boolean(f.reward);

export function tileRowFacts(o: {
    catalogue: { collectibles: readonly CollectibleSet[] };
    itemId: string;
    state: GameState;
    scope: SpoilerScope;
    /** the name of the place heading the row's group; the row's own name when the list has none */
    placeName?: (entry: CollectibleEntry) => string;
}): TileRowFacts | undefined {
    const placeName = o.placeName ?? ((entry: CollectibleEntry) => entry.name);
    for (const set of o.catalogue.collectibles) {
        const entry = set.entries?.find(e => e.id === o.itemId);
        if (!entry) continue;
        const [row] = checklistRows({
            scope: o.scope,
            setId: set.id,
            namesSafe: set.namesSafe,
            entries: [entry],
            state: o.state,
            placeName,
        });
        if (row?.view !== 'shown') return undefined;
        const facts: TileRowFacts = {
            labels: set.factLabels,
            where: entry.where,
            needsText: formatNeeds(entry.needs),
            needItems: entry.needItems ?? [],
            reward: entry.reward,
        };
        return hasFacts(facts) ? facts : undefined;
    }
    return undefined;
}
