import type { GameState } from '@gameslate/sdk';

/** Does a wrapper's state lack something the daemon's own direct read could add? */
export function bridgeStateNeedsEnrich(
    state: GameState,
    wrapperMayOmitStats: readonly string[],
): { any: boolean; stats: boolean } {
    const stats = wrapperMayOmitStats.some(k => state.stats?.[k] === undefined);
    return { stats, any: stats || state.enemies === undefined || state.npcs === undefined };
}

/**
 * Fills what an older launch wrapper omitted from a fresh direct read: the plugin's listed stats
 * (fresh wins for those) plus flags, and enemies/npcs/objective progress when absent.
 */
export function enrichBridgeState(
    state: GameState,
    fresh: GameState,
    wrapperMayOmitStats: readonly string[],
): GameState {
    const { stats: needsStats } = bridgeStateNeedsEnrich(state, wrapperMayOmitStats);
    const filledStats =
        needsStats && fresh.stats
            ? {
                  stats: {
                      ...fresh.stats,
                      ...state.stats,
                      ...Object.fromEntries(
                          wrapperMayOmitStats.flatMap(k => {
                              const v = fresh.stats?.[k] ?? state.stats?.[k];
                              return v === undefined ? [] : [[k, v]];
                          }),
                      ),
                  },
              }
            : {};
    return {
        ...state,
        ...filledStats,
        ...(needsStats && fresh.flags ? { flags: { ...fresh.flags, ...state.flags } } : {}),
        ...(state.enemies === undefined && fresh.enemies !== undefined
            ? { enemies: fresh.enemies }
            : {}),
        ...(state.npcs === undefined && fresh.npcs !== undefined ? { npcs: fresh.npcs } : {}),
        ...(state.objectiveProgress === undefined && fresh.objectiveProgress !== undefined
            ? { objectiveProgress: fresh.objectiveProgress }
            : {}),
    };
}
