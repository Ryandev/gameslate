import type { MapLandmark, PinCategory, PinDoneWord } from '@mabelguide/sdk';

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

/** What a done pin says: the game's word only while the player hasn't ticked it by hand, the same
 * rule that drops its route (`isDonePlace`, MAP-190). */
export function doneStatusWord(
    done: { manual: boolean; auto: boolean },
    autoWord: PinDoneWord,
): PinDoneWord | 'Done' {
    return done.auto && !done.manual ? autoWord : 'Done';
}

/** Whether the pack says this pin's category stays a place to go once the game marks it done
 * (an opened door): MAP-62. */
export function isStillAPlace(categories: readonly PinCategory[] | undefined, lm: MapLandmark) {
    return categories?.find(c => c.id === lm.category)?.stillAPlace === true;
}
