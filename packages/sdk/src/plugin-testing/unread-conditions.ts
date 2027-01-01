import { z } from 'zod';
import type { Catalogue } from '../catalogue/catalogue-schema.js';
import { resolveNamedConditions } from '../catalogue/resolve-named-conditions.js';
import { conditionSites, type Site } from '../catalogue/sites.js';
import { evaluate, type Condition } from '../condition.js';
import { ConditionSchema } from '../condition-schema.js';
import { REVEAL_ONLY_PREFIX } from '../ref-gates.js';
import type { GameState } from '../types-schema.js';

/*
 * For a plugin's own tests, never its `live.ts`: what the pack's conditions ask that the reader's
 * state doesn't say. Such a condition is `unknown`, never "no": a pin's `hiddenWhen` leaves it
 * drawn, a row reads "not tracked" for good, Next passes the step over, and nothing reports it.
 * The reader and the pins each pass their own tests and still don't fit together (Pikmin's ship
 * parts, 2026-12-31).
 */

export interface UnreadOptions {
    /** the game's places by id, from its registry manifest or as its map build writes them: every
     * condition in them is asked too, a place's, a floor's, a cell's and a pin's */
    places?: Readonly<Record<string, object>>;
    /** the floors the manifest declares once for its places */
    sharedLayers?: readonly object[];
    /** the flags, counters and flag sets only another moment sends (one level's, one story's);
     * each needs a test of its own there */
    sentElsewhere?: readonly string[];
}

/* the fields of a map file that hold a condition, or one for each cell */
const HOLDS_CONDITION = /(?:^when|When|By)$/;
/* an objective's lists of ids, each of which the core reads as a condition of its own */
const Ids = z.array(z.string());
const conditionsOfIds = (key: string, value: unknown): Condition[] => {
    if (key === 'completedByFlags') return Ids.parse(value).map(flag => ({ flag }));
    if (key === 'completedByItems') return Ids.parse(value).map(has => ({ has }));
    return [];
};

function placeSites(where: string, value: object, inCells = false): Site[] {
    const fields: [string, unknown][] = Object.entries(value);
    return fields.flatMap(([key, child]): Site[] => {
        const at = `${where}.${key}`;
        const ids = conditionsOfIds(key, child);
        if (ids.length) return ids.map(cond => [at, cond]);
        const holds = HOLDS_CONDITION.test(key);
        const parsed = holds || inCells ? ConditionSchema.safeParse(child) : undefined;
        if (parsed?.success) return [[at, parsed.data]];
        return typeof child === 'object' && child !== null ? placeSites(at, child, holds) : [];
    });
}

/** Each part of a condition that reads one value; a `{ mission }`'s own are asked at the mission. */
function leavesOf(cond: Condition): Condition[] {
    if ('all' in cond) return cond.all.flatMap(leavesOf);
    if ('any' in cond) return cond.any.flatMap(leavesOf);
    if ('not' in cond) return leavesOf(cond.not);
    return 'mission' in cond ? [] : [cond];
}

const inSet = (set: string, index: number, state: GameState) => {
    const bytes = state.flagSets?.[set]?.length;
    const missing = bytes === undefined ? 'is' : `has ${bytes} bytes, so byte ${index} is`;
    return { id: set, says: `flag set "${set}" ${missing} not in the state` };
};

/** What a leaf that reads `unknown` asked for: its id, and a sentence. Undefined for what is left unread on purpose. */
function askedFor(leaf: Condition, state: GameState): { id: string; says: string } | undefined {
    const absent = (id: string, what: string) => ({ id, says: `${what} is not in the state` });
    if ('flag' in leaf)
        return leaf.flag.startsWith(REVEAL_ONLY_PREFIX)
            ? undefined
            : absent(leaf.flag, `flag "${leaf.flag}"`);
    if ('counter' in leaf) return absent(leaf.counter, `counter "${leaf.counter}"`);
    if ('bit' in leaf) return inSet(leaf.bit.set, leaf.bit.index, state);
    if ('byte' in leaf) return inSet(leaf.byte.set, leaf.byte.index, state);
    /* an item in `inventoryUnread` is the reader saying so itself */
    if ('has' in leaf) return state.inventory ? undefined : absent('inventory', 'the inventory');
    if ('variant' in leaf) return absent('variant', 'the variant');
    if ('difficulty' in leaf) return absent('difficulty', 'the difficulty');
    /* `at` always has an answer */
    return undefined;
}

/**
 * What the pack's conditions ask that `state` doesn't say, one line each, with the first place that
 * asks: `flag "job_18" is not in the state: reference jobs/dancer.done and 1 more`. Empty when every
 * condition can answer yes or no. Give it a state the game's own reader made of a save in play, with
 * every evidence group on: a title or loading screen says nothing, and a state made by hand holds
 * what its writer thought of.
 */
export function unreadConditions(
    input: Catalogue,
    state: GameState,
    { places = {}, sharedLayers = [], sentElsewhere = [] }: UnreadOptions = {},
): string[] {
    const sites = [
        ...conditionSites(resolveNamedConditions(input)),
        ...Object.entries(places).flatMap(([id, place]) => placeSites(`place ${id}`, place)),
        ...placeSites('sharedLayers', sharedLayers),
    ];
    const asked = new Map<string, Set<string>>();
    for (const [where, cond] of sites)
        for (const leaf of leavesOf(cond)) {
            if (evaluate(leaf, state) !== 'unknown') continue;
            const what = askedFor(leaf, state);
            if (!what || sentElsewhere.includes(what.id)) continue;
            asked.set(what.says, (asked.get(what.says) ?? new Set()).add(where));
        }
    return [...asked].map(([says, wheres]) => {
        const [first] = wheres;
        return `${says}: ${first}${wheres.size > 1 ? ` and ${wheres.size - 1} more` : ''}`;
    });
}
