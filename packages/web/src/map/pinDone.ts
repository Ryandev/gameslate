import type { MapLandmark, PinCategory, PinDoneWord } from '@gameslate/sdk';

/* How the map words a pin the game itself marks done: its category's `doneWord`, else "Opened".
 * `collectedBy` only says the game tracks a pin (a chest, a statue, an emblem), so the pack, not
 * the core, says which word is true of its pins. */

/** The word for a pin the game itself marks done. */
export function autoDoneWord(
    categories: readonly PinCategory[] | undefined,
    lm: MapLandmark,
): PinDoneWord {
    return categories?.find(c => c.id === lm.category)?.doneWord ?? 'Opened';
}
