import type { CollectibleEntry, MapLandmark } from '@mabelguide/sdk';

/* conditions are parsed JSON: equal when their values are, whatever order their keys came in */
function sameJson(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (Array.isArray(a) || Array.isArray(b)) {
        return (
            Array.isArray(a) &&
            Array.isArray(b) &&
            a.length === b.length &&
            a.every((x, i) => sameJson(x, b[i]))
        );
    }
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
    const bEntries = new Map(Object.entries(b));
    const aEntries = Object.entries(a);
    return (
        aEntries.length === bEntries.size &&
        aEntries.every(([k, v]) => bEntries.has(k) && sameJson(v, bEntries.get(k)))
    );
}

/** Does this map pin stand for this collectible entry? Both are collected by one condition. */
export function pinMatchesEntry(pin: MapLandmark, entry: CollectibleEntry): boolean {
    if (!pin.collectedBy || !entry.collectedBy) return false;
    return sameJson(pin.collectedBy, entry.collectedBy);
}
