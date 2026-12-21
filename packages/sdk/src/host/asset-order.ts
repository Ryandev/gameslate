import type { AssetDescriptor } from '../index.js';

/*
 * The order a run builds its parts in (MAP-51): the part for the place the player is in now first,
 * so that place's map is stored and drawn while the rest build. A part names its places in its
 * descriptor's `locations`; the rest keep the order the plugin listed them in, and so do all of
 * them when the plugin names none or the player's place is none of theirs.
 */
export function currentLocationFirst<T extends Pick<AssetDescriptor, 'locations'>>(
    assets: readonly T[],
    locationId: string | null | undefined,
): T[] {
    if (!locationId) return [...assets];
    const builds = (a: T) => a.locations?.includes(locationId) === true;
    return [...assets.filter(builds), ...assets.filter(a => !builds(a))];
}
