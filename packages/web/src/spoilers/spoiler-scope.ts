import {
    createEvaluationContext,
    namesMatcher,
    reachedAreas,
    spoilerView,
    saveReadIn,
    unseenNames,
    type Catalogue,
    type GameManifest,
    type GameState,
    type NextGoal,
    type SpoilerFacts,
    type SpoilerLevel,
    type SpoilerView,
} from '@mabelguide/sdk';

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
    /**
     * What Next names for the goal pins (MAP-440); null when it shows nothing, and none for a scope
     * nobody asked it of (a test's), which reads as null. A pin with a `goal` waits for it (MAP-441).
     */
    nextGoal?: NextGoal | null;
    /** the place Next's own pin leads to, when that pin is a way out (MAP-573) */
    nextLeadsTo?: string | undefined;
    /** location ids this device has seen the player in (SPOILERS-12) */
    visited: ReadonlySet<string>;
    /** the place the player is in now (`playerPlaceOf`), always visited */
    here: string | undefined;
    isRevealed: (key: string) => boolean;
    /** what a reached place is called (MAP-572): none for one not reached, or a scope with no manifest */
    reachedName?: (placeId: string) => string | undefined;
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

/* SPOILERS-46: the areas the save says it reached count as visited beside what the device saw;
 * an unmet or unknown `reachedWhen` adds none. */
function withReachedAreas(p: SpoilerScopeInput): SpoilerScopeInput {
    if (!p.manifest || !p.state) return p;
    const ctx = p.catalogue ? createEvaluationContext(p.catalogue, p.state) : {};
    const reached = reachedAreas(p.manifest.locations, p.state, ctx).filter(
        id => !p.visited.has(id),
    );
    return reached.length === 0 ? p : { ...p, visited: new Set([...p.visited, ...reached]) };
}

/* The areas not visited, by the names the page would draw for them; the player's own place is
 * always visited. A name a visited area has too is known, whatever else is called that (SPOILERS-86). */
function unvisitedAreaNames(p: SpoilerScopeInput): string[] {
    if (!p.manifest) return [];
    const visited = new Set<string>();
    const unvisited: string[] = [];
    for (const [id, { name }] of Object.entries(p.manifest.locations)) {
        if (p.visited.has(id) || id === p.here) visited.add(name);
        else unvisited.push(name);
    }
    return unvisited.filter(name => !visited.has(name));
}

export function buildSpoilerScope(input: SpoilerScopeInput): SpoilerScope {
    const p = withReachedAreas(input);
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
        reachedName: id =>
            p.visited.has(id) || id === p.here ? p.manifest?.locations[id]?.name : undefined,
        namesUnseen,
        view: (key, facts, texts) =>
            spoilerView(p.level, {
                ...facts,
                revealed: isRevealed(key),
                namesUnseen: texts.some(namesUnseen),
                saveRead: saveReadIn(p.state),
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
