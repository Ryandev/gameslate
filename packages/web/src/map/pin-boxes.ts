/* Screen boxes of what the Map draws: pins' markers, the player (measured, for the label pass). */

import type { Box } from './label-box.js';
import { NEXT_PIN_CLASS, nextRingBox } from './next-pin.js';

export const boxOf = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
};

export const isShown = (el: Element) => el.getClientRects().length > 0;

/** Each drawn pin's marker; the Next pin's is its ring (MAP-395). */
export const pinMarkBoxes = (pins: readonly HTMLElement[]): Box[] =>
    pins.flatMap(pin => {
        const marker = pin.firstElementChild;
        if (!marker || !isShown(marker)) return [];
        return [pin.classList.contains(NEXT_PIN_CLASS) ? nextRingBox(boxOf(pin)) : boxOf(marker)];
    });

/* The player as drawn: pin labels keep clear of it, and place names where they can (they lie
 * under it, MAP-31). */
export function playerBoxes(viewport: HTMLElement): Box[] {
    const player = viewport.querySelector<HTMLElement>('.player-pin');
    return player && player.style.opacity !== '0' && isShown(player) ? [boxOf(player)] : [];
}
