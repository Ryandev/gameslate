import type { MapLandmark } from '@gameslate/sdk';

/* How the map words a pin's done state. A pin with `collectedBy` is a pickup the game tracks (an
 * emblem, a key): it is "Collected", never "Opened", and a hand tick adds nothing the state
 * doesn't already say. Any other pin the game marks done was opened. */

/** The word for a pin the game itself marks done. */
export function autoDoneWord(lm: MapLandmark): 'Collected' | 'Opened' {
    return lm.collectedBy === undefined ? 'Opened' : 'Collected';
}

/** Whether the card offers "Mark as done": not for a pin the game's own state tracks. */
export function offersMarkDone(lm: MapLandmark): boolean {
    return lm.collectedBy === undefined;
}
