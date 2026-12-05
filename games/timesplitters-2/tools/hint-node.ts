export interface HintOptions {
    minDifficulty?: string;
    difficulties?: string[];
    objectivesIncomplete?: string[];
    objectivesComplete?: string[];
    inventory?: string[];
    flags?: string[];
    excludeInventory?: string[];
    excludeObjectivesComplete?: string[];
    reveals?: string[];
    isPlotSpoiler?: boolean;
}

type StringLists = Record<string, string | string[]>;

export interface HintNode {
    id: string;
    locationIds: string[];
    requires: StringLists;
    excludes: StringLists;
    reveals: string[];
    isPlotSpoiler: boolean;
    tiers: { '1': string; '2': string; '3': string };
}

const nonEmpty = (list: string[] | undefined): list is string[] =>
    list !== undefined && list.length > 0;

/*
 * Key order is part of the registry bytes, so requires/excludes are filled in a fixed order.
 * Empty lists are dropped, except `difficulties`, where an empty list means "never".
 */
function buildRequires(o: HintOptions): StringLists {
    const req: StringLists = {};
    if (o.minDifficulty) req.minDifficulty = o.minDifficulty;
    if (o.difficulties !== undefined) req.difficulties = o.difficulties;
    if (nonEmpty(o.objectivesIncomplete)) req.objectivesIncomplete = o.objectivesIncomplete;
    if (nonEmpty(o.objectivesComplete)) req.objectivesComplete = o.objectivesComplete;
    if (nonEmpty(o.inventory)) req.inventory = o.inventory;
    if (nonEmpty(o.flags)) req.flags = o.flags;
    return req;
}

function buildExcludes(o: HintOptions): StringLists {
    const exc: StringLists = {};
    if (nonEmpty(o.excludeInventory)) exc.inventory = o.excludeInventory;
    if (nonEmpty(o.excludeObjectivesComplete)) exc.objectivesComplete = o.excludeObjectivesComplete;
    return exc;
}

export function hintNode(
    id: string,
    locationIds: string[],
    [t1, t2, t3]: readonly [string, string, string],
    options: HintOptions,
): HintNode {
    return {
        id,
        locationIds,
        requires: buildRequires(options),
        excludes: buildExcludes(options),
        reveals: options.reveals ?? [],
        isPlotSpoiler: options.isPlotSpoiler ?? false,
        tiers: { '1': t1, '2': t2, '3': t3 },
    };
}
