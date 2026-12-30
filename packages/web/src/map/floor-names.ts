import { joinLevels, levelAbove, ownLevel } from '@mabelguide/sdk';

/* What a floor button says: its own level where the pack gives levels (MAP-37), else its name
 * without the place's, which the caption under the buttons already shows (MAP-15). */

const SEPARATORS = [' - ', ' – ', ' — ', ': '];

/** The floor's name after "<place><separator>" or inside "<place> (…)", trimmed; else undefined. */
function nameAfterPlace(name: string, placeTitle: string): string | undefined {
    const place = placeTitle.trim();
    /* compared letter for letter in the original string: lowercasing can change a string's length
     * ("İ" becomes two code units), so a lowercased prefix's length can't slice the original */
    const head = name.slice(0, place.length);
    if (!place || head.localeCompare(place, undefined, { sensitivity: 'accent' }) !== 0)
        return undefined;
    const rest = name.slice(place.length);
    const separator = SEPARATORS.find(s => rest.startsWith(s));
    if (separator !== undefined) return rest.slice(separator.length).trim();
    /* "<place> (<rest>)": the brackets hold the whole rest */
    return /^ \(([^()]+)\)$/.exec(rest)?.[1]?.trim();
}

/**
 * One label per floor, in order. A floor whose rest would be empty keeps its name; if two labels
 * would read alike, every floor says the level above its own too (or keeps its name, with no
 * levels), so the buttons still tell floors apart.
 */
export function floorButtonLabels(
    floors: readonly { name: string; levels?: readonly string[] }[],
    placeTitle: string,
): string[] {
    const labels = floors.map(f => ownLevel(f) ?? (nameAfterPlace(f.name, placeTitle) || f.name));
    const distinct = new Set(labels.map(l => l.toLowerCase()));
    if (distinct.size === labels.length) return labels;
    return floors.map(f => {
        const above = levelAbove(f);
        const own = ownLevel(f);
        return above !== undefined && own !== undefined ? joinLevels([above, own]) : f.name;
    });
}

/** The floors as their buttons name them, for everything else that names a floor (MAP-13, MAP-14). */
export function floorsNamedAsButtons<T extends { name: string; levels?: readonly string[] }>(
    floors: readonly T[],
    placeTitle: string,
): T[] {
    const labels = floorButtonLabels(floors, placeTitle);
    return floors.map((f, i) => ({ ...f, name: labels[i] ?? f.name }));
}
