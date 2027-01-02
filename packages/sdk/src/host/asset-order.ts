import type { AssetDescriptor } from '../index.js';

type PlacedPart = Pick<AssetDescriptor, 'id' | 'locations'>;

/**
 * Whether a part builds the map of a place (MAP-51): it names the place in its `locations`, or it
 * names none and its own id is the place's (MAP-651).
 */
export function buildsPlace(part: PlacedPart, placeId: string): boolean {
    return part.locations?.length ? part.locations.includes(placeId) : part.id === placeId;
}

/*
 * The order a run builds its parts in (MAP-51): the parts for the place the player is in now first,
 * so that place's map is stored and drawn while the rest build. The rest keep the order the plugin
 * listed them in, and so do all of them when no part builds the player's place.
 */
export function currentLocationFirst<T extends PlacedPart>(
    assets: readonly T[],
    locationId: string | null | undefined,
): T[] {
    if (!locationId) return [...assets];
    const builds = (part: T) => buildsPlace(part, locationId);
    return [...assets.filter(builds), ...assets.filter(part => !builds(part))];
}
