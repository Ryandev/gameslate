import type { DIFFICULTIES } from './data/manifest-static.js';

type Difficulty = keyof typeof DIFFICULTIES;

/** Gates of one hint node; names follow the retired Python builder's keyword arguments. */
export interface HintGates {
    objInc?: string[];
    objComp?: string[];
    minDiff?: Difficulty;
    diffs?: Difficulty[];
    reqInv?: string[];
    reqFlags?: string[];
    excInv?: string[];
    excFlags?: string[];
    reveals?: string[];
}

export interface HintNode {
    id: string;
    locationIds: [string];
    requires: Partial<Record<RequireKey, string | string[]>>;
    excludes: Partial<Record<ExcludeKey, string | string[]>>;
    reveals: string[];
    isPlotSpoiler: false;
    tiers: { 1: string; 2: string; 3: string };
}

type RequireKey =
    | 'minDifficulty'
    | 'difficulties'
    | 'objectivesIncomplete'
    | 'objectivesComplete'
    | 'inventory'
    | 'flags';

type ExcludeKey = 'inventory' | 'flags';

/* Absent and empty gates are both omitted, and the key order is fixed: hints.json is diffed byte-for-byte. */
function definedGates<K extends string>(
    pairs: Array<[K, string | string[] | undefined]>,
): Partial<Record<K, string | string[]>> {
    const out: Partial<Record<K, string | string[]>> = {};
    for (const [key, value] of pairs) if (value?.length) out[key] = value;
    return out;
}

/** One gated hint: the three tiers escalate from a nudge to the full solution. */
export function node(
    id: string,
    location: string,
    [t1, t2, t3]: [string, string, string],
    gates: HintGates = {},
): HintNode {
    return {
        id,
        locationIds: [location],
        requires: definedGates<RequireKey>([
            ['minDifficulty', gates.minDiff],
            ['difficulties', gates.diffs],
            ['objectivesIncomplete', gates.objInc],
            ['objectivesComplete', gates.objComp],
            ['inventory', gates.reqInv],
            ['flags', gates.reqFlags],
        ]),
        excludes: definedGates<ExcludeKey>([
            ['inventory', gates.excInv],
            ['flags', gates.excFlags],
        ]),
        reveals: gates.reveals ?? [],
        isPlotSpoiler: false,
        tiers: { 1: t1, 2: t2, 3: t3 },
    };
}
