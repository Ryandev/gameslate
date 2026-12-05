import type { Catalogue, CatalogueChip, CatalogueCounter, CatalogueItem } from '@gameslate/sdk';

/** A catalogue with nothing declared, for packs to spread their few sections over. */
export const EMPTY_CATALOGUE: Catalogue = {
    items: [],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
};

/** "Where do I use the X here?" while a mission gadget is carried. */
export function gadgetChips(gadgets: readonly CatalogueItem[]): CatalogueChip[] {
    return gadgets.map(g => ({
        id: `use_${g.id}`,
        label: `Where to use ${g.label}`,
        prompt: `Where and how do I use the ${g.label} in {location}?`,
        when: { has: g.id },
    }));
}

/** Health and shield bars as percent counters (role health / armor), filled by `meterCounters`. */
export const SHOOTER_METERS = [
    { id: 'healthPct', label: 'Health', role: 'health', max: 100, format: 'percent' },
    { id: 'shieldPct', label: 'Shield', role: 'armor', max: 100, format: 'percent' },
] as const satisfies CatalogueCounter[];

/** `SHOOTER_METERS` values from 0..1 bars */
export function shooterMeterCounters(stats: {
    health: number;
    shield: number;
}): Record<string, number> {
    return { healthPct: Math.round(stats.health * 100), shieldPct: Math.round(stats.shield * 100) };
}
