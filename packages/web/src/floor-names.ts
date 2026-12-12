/* What a floor button says: its name without the place's, which the caption under the buttons
 * already shows (MAP-15). */

const SEPARATORS = [' - ', ' – ', ' — ', ': '];

/** The floor's name after "<place><separator>" or inside "<place> (…)", trimmed; else undefined. */
function nameAfterPlace(name: string, placeTitle: string): string | undefined {
    const place = placeTitle.trim().toLowerCase();
    if (!place || !name.toLowerCase().startsWith(place)) return undefined;
    const rest = name.slice(place.length);
    const separator = SEPARATORS.find(s => rest.startsWith(s));
    if (separator !== undefined) return rest.slice(separator.length).trim();
    /* "<place> (<rest>)": the brackets hold the whole rest */
    return /^ \(([^()]+)\)$/.exec(rest)?.[1]?.trim();
}

/**
 * One label per floor, in order. A floor whose rest would be empty keeps its name; if two labels
 * would read alike, every floor keeps its name, so the buttons still tell floors apart.
 */
export function floorButtonLabels(
    floors: readonly { name: string }[],
    placeTitle: string,
): string[] {
    const labels = floors.map(f => nameAfterPlace(f.name, placeTitle) || f.name);
    const distinct = new Set(labels.map(l => l.toLowerCase()));
    return distinct.size === labels.length ? labels : floors.map(f => f.name);
}
