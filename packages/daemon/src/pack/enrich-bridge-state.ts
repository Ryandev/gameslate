import type { GameState } from '@mabelguide/sdk';
import type { WrapperMayOmit } from '@mabelguide/sdk/plugin';

/* a listed id the wrapper's record lacks */
const lacks = (record: Readonly<Record<string, unknown>> | undefined, ids: readonly string[]) =>
    ids.some(id => record?.[id] === undefined);

/* a prefix no id of the wrapper's record starts with */
const lacksPrefixed = (
    record: Readonly<Record<string, unknown>> | undefined,
    prefixes: readonly string[],
) => {
    const ids = Object.keys(record ?? {});
    return prefixes.some(p => !ids.some(id => id.startsWith(p)));
};

/** Does a wrapper's state lack something the daemon's own direct read could add? */
export function bridgeStateNeedsEnrich(
    state: GameState,
    mayOmit: WrapperMayOmit,
): { any: boolean; listed: boolean } {
    const listed =
        lacks(state.counters, mayOmit.counters ?? []) ||
        lacks(state.flagSets, mayOmit.flagSets ?? []) ||
        lacksPrefixed(state.flagSets, mayOmit.flagSetPrefixes ?? []);
    return { listed, any: listed || state.enemies === undefined || state.npcs === undefined };
}

/* the wrapper's record with the fresh one under it, and the listed ids from the fresh read */
function fill<T>(
    wrapper: Record<string, T> | undefined,
    fresh: Record<string, T> | undefined,
    ids: readonly string[],
): Record<string, T> | undefined {
    if (!fresh) return wrapper;
    const listed = ids.flatMap(id => {
        const v = fresh[id] ?? wrapper?.[id];
        return v === undefined ? [] : [[id, v] as const];
    });
    return { ...fresh, ...wrapper, ...Object.fromEntries(listed) };
}

/* the flag set ids to take from the direct read: the listed ones, and every one it has under a
 * listed prefix */
const listedFlagSets = (fresh: GameState, mayOmit: WrapperMayOmit): string[] => [
    ...(mayOmit.flagSets ?? []),
    ...Object.keys(fresh.flagSets ?? {}).filter(id =>
        (mayOmit.flagSetPrefixes ?? []).some(p => id.startsWith(p)),
    ),
];

/**
 * Fills what an older launch wrapper omitted from a fresh direct read: the plugin's listed
 * counters and flag sets (fresh wins for those) plus flags, and enemies/npcs/objective progress
 * when absent.
 */
export function enrichBridgeState(
    state: GameState,
    fresh: GameState,
    mayOmit: WrapperMayOmit,
): GameState {
    const { listed } = bridgeStateNeedsEnrich(state, mayOmit);
    const counters = listed
        ? fill(state.counters, fresh.counters, mayOmit.counters ?? [])
        : undefined;
    const flagSets = listed
        ? fill(state.flagSets, fresh.flagSets, listedFlagSets(fresh, mayOmit))
        : undefined;
    return {
        ...state,
        ...(counters ? { counters } : {}),
        ...(flagSets ? { flagSets } : {}),
        ...(listed && fresh.flags ? { flags: { ...fresh.flags, ...state.flags } } : {}),
        ...(state.enemies === undefined && fresh.enemies !== undefined
            ? { enemies: fresh.enemies }
            : {}),
        ...(state.npcs === undefined && fresh.npcs !== undefined ? { npcs: fresh.npcs } : {}),
        ...(state.objectiveProgress === undefined && fresh.objectiveProgress !== undefined
            ? { objectiveProgress: fresh.objectiveProgress }
            : {}),
    };
}
