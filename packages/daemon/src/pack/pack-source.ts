import { guardNotNull, resolveNamedConditionsOf, type GamePack } from '@mabelguide/sdk';

/** What asking for a game's pack answers. */
export type PackAnswer =
    /* `written`: as the plugin wrote it (what `/api/packs` serves); `resolved`: its named
     * conditions resolved, for the daemon's own reading (NAMEDCOND-02) */
    | { kind: 'pack'; written: GamePack; resolved: GamePack }
    /* the game's pack couldn't be read; `reason` is the core's own words, for the log only */
    | { kind: 'unreadable'; reason: string }
    /* the same, but it may pass (two games being read, an open that ran over its time): no one keeps
     * it, so the next ask opens the game again (GAMECODE-27) */
    | { kind: 'passing'; reason: string };

/**
 * Where a game's pack comes from, through one call (GAMECODE-09). A one-file plugin's packs are all
 * in hand, so it answers at once; a plugin by game will open the game's file to answer (not built:
 * #1249 step 6).
 */
export interface PackSource {
    /** Whether a loaded plugin has a pack for the game, from what the plugin said at its load.
     * It opens nothing, so the plugin list, the permissions and the live readers may ask it freely. */
    lists(gameId: string): boolean;
    /** The game's pack. Only for a game `lists` says yes to; this is the call that may open it. */
    ask(gameId: string): PackAnswer;
}

/** The one-file plugins' source: every pack as the load described it. A pack whose named
 * conditions can't be resolved is left out, never half-read. */
export function packsSource(packs: readonly GamePack[]): PackSource {
    const answers = new Map<string, PackAnswer>();
    for (const written of packs) {
        const r = resolveNamedConditionsOf(written.catalogue);
        if (r.ok) {
            answers.set(written.id, {
                kind: 'pack',
                written,
                resolved: { ...written, catalogue: r.catalogue },
            });
        } else console.error(`[plugins] ${written.id}: pack left out: ${r.problems.join('; ')}`);
    }
    return {
        lists: gameId => answers.has(gameId),
        ask: gameId => {
            const answer = answers.get(gameId);
            guardNotNull(answer, `no loaded plugin has a pack for ${gameId}`);
            return answer;
        },
    };
}
