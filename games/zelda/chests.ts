import type { CatalogueItem, PinRule } from '@gameslate/sdk';

/*
 * Pin rules shared by the Zelda packs (OoT, MM): a big-item chest is collected once the item is
 * owned. Randomizer seeds shuffle chest contents, so item-based rules never apply there.
 */

export interface ChestItem {
    /** registry pin label, e.g. "Hookshot Chest" */
    chest: string;
    /** owning any of these means the chest was opened (Longshot implies the Hookshot chest) */
    items: string[];
}

/** Catalogue entries for equipment the chest rules reference, so the contract check sees them. */
export function equipmentItems(labels: Record<string, string>): CatalogueItem[] {
    return Object.entries(labels).map(([id, label]) => ({
        id,
        label,
        icon: id,
        category: 'equipment',
    }));
}

/* Dungeon items are tracked in the save even in randomizer, so these rules always apply. */
export const DUNGEON_ITEM_RULES: PinRule[] = [
    ['boss_key', 'Boss Key Chest', 'has_boss_key'],
    ['dungeon_map', 'Dungeon Map Chest', 'has_dungeon_map'],
    ['compass', 'Compass Chest', 'has_compass'],
].map(([item = '', chest = '', flag = '']) => ({
    id: `chest_${item}`,
    match: { label: chest },
    collectedBy: { any: [{ flag }, { has: item }] },
}));

export function chestItemRules(chests: readonly ChestItem[]): PinRule[] {
    return chests.map(c => ({
        id: `chest_${c.chest
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/_$/, '')}`,
        match: { label: c.chest },
        collectedBy: {
            all: [{ not: { variant: 'randomizer' } }, { any: c.items.map(has => ({ has })) }],
        },
    }));
}
