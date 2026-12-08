import type { CollectibleEntry, MapLandmark } from '@gameslate/sdk';

/** Does this map pin stand for this collectible entry? Both are collected by one condition. */
export function pinMatchesEntry(pin: MapLandmark, entry: CollectibleEntry): boolean {
    if (!pin.collectedBy || !entry.collectedBy) return false;
    return JSON.stringify(pin.collectedBy) === JSON.stringify(entry.collectedBy);
}
