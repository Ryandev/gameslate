import { selectMapLayer } from './logic.js';
import type { LocationMeta } from './registry.js';
import type { Position3D } from './types.js';

/*
 * A place or a floor as ordered levels, broadest first (MAP-36, sdk 0.16.0): ["Lea Monde", "Wine
 * Cellar", "Gallows"]. No level has a kind: a Zelda floor is a floor, a Vagrant Story "floor" a
 * room, and software only needs to know how deep a level is. A record's own level is its last.
 */

/** How a list of levels reads as one name, out of context. */
export const LEVEL_SEPARATOR = ' › ';

export const joinLevels = (levels: readonly string[]): string => levels.join(LEVEL_SEPARATOR);

type Levelled = { readonly levels?: readonly string[] | undefined };
type Named = Levelled & Pick<LocationMeta, 'name'>;

/**
 * The levels that name where the player is, out of context: the floor's whole list when it gives
 * one, else the place's, else its name alone.
 */
export function levelsOf(place: Named, floor?: Levelled): readonly string[] {
    return floor?.levels ?? place.levels ?? [place.name];
}

/**
 * The levels that name where the player is, out of context ("Lea Monde › Wine Cellar ›
 * Gallows"): those of the floor their position puts them on, where it gives any.
 */
export function levelsHere(
    place: Named & Pick<LocationMeta, 'map'>,
    position: Position3D | null | undefined,
): readonly string[] {
    const map = place.map;
    const floorId = map && position ? selectMapLayer(map, position, null, 0).layerId : undefined;
    return levelsOf(
        place,
        map?.layers.find(l => l.id === floorId),
    );
}

/** The level a floor sits in (the one above its own), or undefined when it gives none. */
export function levelAbove(floor: Levelled): string | undefined {
    return floor.levels && floor.levels.length >= 2 ? floor.levels.at(-2) : undefined;
}

/** A floor's own level, or undefined when it gives no levels. */
export function ownLevel(floor: Levelled): string | undefined {
    return floor.levels?.at(-1);
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function repeats(levels: readonly string[] | undefined): string | undefined {
    for (let i = 1; levels && i < levels.length; i++) {
        const own = levels[i];
        const above = levels[i - 1];
        if (own !== undefined && above !== undefined && same(own, above)) return own;
    }
    return undefined;
}

/**
 * What's wrong with the levels a game's places and floors give, one line each: a level that
 * repeats the one above it, and a floor whose list doesn't start with its place's. Empty when
 * there are none or all are well formed. A plugin's own tests can call it on its manifest.
 */
export function levelProblems(locations: Readonly<Record<string, LocationMeta>>): string[] {
    const problems: string[] = [];
    for (const [id, loc] of Object.entries(locations)) {
        const dup = repeats(loc.levels);
        if (dup !== undefined)
            problems.push(`place ${id}: level "${dup}" repeats the level above it`);
        for (const layer of loc.map?.layers ?? []) {
            const at = `place ${id}, floor ${layer.id}`;
            const own = repeats(layer.levels);
            if (own !== undefined)
                problems.push(`${at}: level "${own}" repeats the level above it`);
            const head = loc.levels;
            if (head && layer.levels && !head.every((l, i) => layer.levels?.[i] === l))
                problems.push(`${at}: levels don't start with the place's levels`);
        }
    }
    return problems;
}
