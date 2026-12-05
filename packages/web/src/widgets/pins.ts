import type { CollectibleEntry, Condition, MapLandmark } from '@gameslate/sdk';

function bitOf(cond: Condition | undefined): { set: string; index: number; mask: number } | null {
    return cond && 'bit' in cond ? cond.bit : null;
}

/**
 * Does this map pin stand for this collectible entry? Pins carrying the generic `collectedBy`
 * match on an identical condition. Registry pins from before v3 carry `gsFlag` / `chestFlag`
 * instead; those are matched on the same flag-set layout the decoder streams
 * (`chests`: scene*4 + flag>>3, so the in-scene flag is (index & 3)*8 + log2(mask)).
 */
export function pinMatchesEntry(pin: MapLandmark, entry: CollectibleEntry): boolean {
    if (pin.collectedBy && entry.collectedBy) {
        return JSON.stringify(pin.collectedBy) === JSON.stringify(entry.collectedBy);
    }
    const bit = bitOf(entry.collectedBy);
    if (!bit) return false;
    if (pin.gsFlag && bit.set === 'gs') {
        return pin.gsFlag.index === bit.index && pin.gsFlag.mask === bit.mask;
    }
    if (pin.chestFlag !== undefined && bit.set === 'chests') {
        return (bit.index & 3) * 8 + Math.log2(bit.mask) === pin.chestFlag;
    }
    return false;
}
