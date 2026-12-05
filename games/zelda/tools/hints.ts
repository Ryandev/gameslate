/* Tiered, gated hints: tier 1 nudges, tier 2 names the mechanic, tier 3 spells it out. */

export interface HintSpec {
    id: string;
    locations: string[];
    tiers: [string, string, string];
    age?: 'child' | 'adult';
    objectivesIncomplete?: string[];
    objectivesComplete?: string[];
    requiresInventory?: string[];
    requiresFlags?: string[];
    excludesInventory?: string[];
    excludesFlags?: string[];
}

export interface HintNode {
    id: string;
    locationIds: string[];
    requires: Record<string, string | string[]>;
    excludes: Record<string, string[]>;
    reveals: string[];
    isPlotSpoiler: boolean;
    tiers: { '1': string; '2': string; '3': string };
}

/** Copies only the non-empty fields, in order: an absent or empty gate isn't written. */
function gates<T extends string | string[]>(
    fields: ReadonlyArray<[string, T | undefined]>,
): Record<string, T> {
    const out: Record<string, T> = {};
    for (const [key, value] of fields) if (value?.length) out[key] = value;
    return out;
}

export function toHintNode(spec: HintSpec): HintNode {
    const [t1, t2, t3] = spec.tiers;
    return {
        id: spec.id,
        locationIds: spec.locations,
        requires: gates<string | string[]>([
            ['age', spec.age],
            ['objectivesIncomplete', spec.objectivesIncomplete],
            ['objectivesComplete', spec.objectivesComplete],
            ['inventory', spec.requiresInventory],
            ['flags', spec.requiresFlags],
        ]),
        excludes: gates([
            ['inventory', spec.excludesInventory],
            ['flags', spec.excludesFlags],
        ]),
        reveals: [],
        isPlotSpoiler: false,
        tiers: { '1': t1, '2': t2, '3': t3 },
    };
}
