import {
    createEvaluationContext,
    namesMatcher,
    spoilerView,
    unseenNames,
    type Catalogue,
    type GameManifest,
    type GameState,
    type SpoilerFacts,
    type SpoilerLevel,
    type SpoilerView,
} from '@gameslate/sdk';

/*
 * One game's spoiler level, its reveals and the names it keeps back, as every page, the map and
 * the chat read them (docs/specs/spoilers.md). Built once per state; a thing asks `view` with its
 * own facts and the names it would draw.
 */

/** The place the player is in, which counts as visited (SPOILERS-12): the state's, once its run
 * has reached play (`played`, SHELL-28); none before: an attract demo's level or a boot screen's
 * place is no area visited (SPOILERS-30). */
export function playerPlaceOf(
    state: Pick<GameState, 'locationId'> | null,
    played: boolean,
): string | undefined {
    return state && played ? state.locationId : undefined;
}

export interface SpoilerScope {
    level: SpoilerLevel;
    /** location ids this device has seen the player in (SPOILERS-12) */
    visited: ReadonlySet<string>;
    /** the place the player is in now (`playerPlaceOf`), always visited */
    here: string | undefined;
    isRevealed: (key: string) => boolean;
    /** whether a text names something unseen at this level (SPOILERS-07) */
    namesUnseen: (text: string) => boolean;
    /** what this level draws of a thing, its names checked (SPOILERS-05) */
    view: (
        key: string,
        facts: Omit<SpoilerFacts, 'revealed' | 'namesUnseen'>,
        names: readonly string[],
    ) => SpoilerView;
}

export interface SpoilerScopeInput {
    level: SpoilerLevel;
    reveals: readonly string[];
    catalogue: Catalogue | undefined;
    state: GameState | null;
    manifest: GameManifest | null;
    /** location ids this device has seen the player in */
    visited: ReadonlySet<string>;
    /** the place the player is in now (`playerPlaceOf`) */
    here: string | undefined;
}

/* The areas not visited, by the names the page would draw for them; the player's own place is
 * always visited. */
function unvisitedAreaNames(p: SpoilerScopeInput): string[] {
    if (!p.manifest) return [];
    return Object.entries(p.manifest.locations)
        .filter(([id]) => !p.visited.has(id) && id !== p.here)
        .map(([, loc]) => loc.name);
}

export function buildSpoilerScope(p: SpoilerScopeInput): SpoilerScope {
    const revealed = new Set(p.reveals);
    const isRevealed = (key: string) => revealed.has(key);
    const names =
        p.level === 'all'
            ? []
            : !p.catalogue || !p.state
              ? unvisitedAreaNames(p)
              : unseenNames({
                    catalogue: p.catalogue,
                    state: p.state,
                    ctx: createEvaluationContext(p.catalogue, p.state),
                    level: p.level,
                    isRevealed,
                    unvisitedAreas: unvisitedAreaNames(p),
                });
    const namesUnseen = namesMatcher(names);
    return {
        level: p.level,
        visited: p.visited,
        here: p.here,
        isRevealed,
        namesUnseen,
        view: (key, facts, texts) =>
            spoilerView(p.level, {
                ...facts,
                revealed: isRevealed(key),
                namesUnseen: texts.some(namesUnseen),
            }),
    };
}

/** Level 3 with nothing kept back: what the pages drew before there were levels. */
export const EVERYTHING_SCOPE: SpoilerScope = buildSpoilerScope({
    level: 'all',
    reveals: [],
    catalogue: undefined,
    state: null,
    manifest: null,
    visited: new Set(),
    here: undefined,
});
