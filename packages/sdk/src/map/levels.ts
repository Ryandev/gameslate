import { selectMapLayer } from '../logic.js';
import type { LocationMeta } from '../registry-schema.js';
import type { Position3D } from '../types-schema.js';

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

/** The levels that name a pin's place out of context: those of the floor that holds the pin. */
export function levelsOfPin(
    place: Named & Pick<LocationMeta, 'map'>,
    pinId: string,
): readonly string[] {
    const floor = place.map?.layers.find(l => l.landmarks.some(lm => lm.id === pinId));
    return levelsOf(place, floor);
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

/* a floor's own level that another floor of the place names as the level above it */
function captionClashes(id: string, loc: LocationMeta): string[] {
    const layers = loc.map?.layers ?? [];
    return layers.flatMap(a =>
        layers.flatMap(b => {
            const own = ownLevel(a);
            const above = levelAbove(b);
            return a !== b && own !== undefined && above !== undefined && same(own, above)
                ? [`place ${id}: floor ${a.id}'s level "${own}" is the level above floor ${b.id}`]
                : [];
        }),
    );
}

/**
 * What's wrong with the levels a game's places and floors give, one line each: a level that
 * repeats the one above it, a floor whose list doesn't start with its place's and go deeper, and
 * a floor whose own level is another floor's level above (so a caption would read like a button).
 * Empty when there are none or all are well formed. A plugin's own tests can call it on its manifest.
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
            const inPlace =
                !head ||
                !layer.levels ||
                (layer.levels.length > head.length &&
                    head.every((l, i) => same(l, layer.levels?.[i] ?? '')));
            if (!inPlace)
                problems.push(`${at}: levels don't start with the place's levels and go deeper`);
        }
        for (const clash of captionClashes(id, loc)) problems.push(clash);
    }
    return problems;
}
