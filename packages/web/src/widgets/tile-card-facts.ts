import {
    factLabelWords,
    type Catalogue,
    type CollectibleEntry,
    type CollectibleSet,
    type GameManifest,
    type GameState,
    type PackData,
    type ReferenceEntry,
} from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { factsDrawn } from './FactLines.js';
import { entryPlaceName } from './checklist-rows.js';
import { hasFacts, tileRowFacts, type TileRowFacts } from './tile-row-facts.js';
import type { CollectibleLoad } from './useCollectibleEntries.js';

/*
 * ITEMS-106: what a tapped tile's card takes from the lists. The rows are the ones the list shows
 * (declared, or loaded from a set's local file), its place is named as the list names it, and a
 * line the guide entry already draws under the same label is not drawn again.
 */

export type { TileRowFacts };

export interface TileRowSource {
    /** the sets that have their rows now; a set whose file has not loaded has none yet */
    sets: readonly CollectibleSet[];
    /** the place heading a row, as the list names it (SPOILERS-07) */
    placeName: (entry: CollectibleEntry) => string;
}

export function tileRowSource(options: {
    pack: Pick<PackData, 'catalogue'>;
    load: CollectibleLoad;
    manifest: GameManifest | null;
}): TileRowSource {
    const loaded = options.load.status === 'ready' ? options.load.bySet : {};
    const sets = options.pack.catalogue.collectibles.flatMap(set => {
        const entries = set.entries ?? loaded[set.id];
        return entries ? [{ ...set, entries }] : [];
    });
    return { sets, placeName: entryPlaceName(options.manifest) };
}

/** the row's lines the entry does not already say: the same kind of line under the same words */
function beyondEntry(facts: TileRowFacts, entry: ReferenceEntry): TileRowFacts | undefined {
    const said = factsDrawn({
        where: entry.where,
        needsText: entry.needsText,
        needItems: (entry.needs?.length ?? 0) > 0,
        reward: entry.reward,
    });
    /* the entry is drawn in a quest's words (EntryDetails) */
    const theirs = factLabelWords(undefined);
    const ours = factLabelWords(facts.labels);
    const drops = {
        where: said.where && theirs.where === ours.where,
        needs: said.needs && theirs.needs === ours.needs,
        reward: said.reward && theirs.reward === ours.reward,
    };
    const rest: TileRowFacts = {
        labels: facts.labels,
        where: drops.where ? undefined : facts.where,
        needsText: drops.needs ? null : facts.needsText,
        needItems: drops.needs ? [] : facts.needItems,
        reward: drops.reward ? undefined : facts.reward,
    };
    return hasFacts(rest) ? rest : undefined;
}

/** the row facts a tile's card draws under its guide entry (if it has one) */
export function tileCardFacts(options: {
    source: TileRowSource | undefined;
    catalogue: Catalogue;
    itemId: string;
    state: GameState;
    scope: SpoilerScope;
    entry: ReferenceEntry | undefined;
}): TileRowFacts | undefined {
    const facts = tileRowFacts({
        catalogue: { collectibles: options.source?.sets ?? options.catalogue.collectibles },
        itemId: options.itemId,
        state: options.state,
        scope: options.scope,
        ...(options.source ? { placeName: options.source.placeName } : {}),
    });
    return facts && options.entry ? beyondEntry(facts, options.entry) : facts;
}
