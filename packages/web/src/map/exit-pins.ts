/*
 * What an exit that opens a map (MAP-518) adds to the label pass and to the stacking (MAP-558 to
 * MAP-561, #839). Kept out of map-labels.ts, which was already long.
 */

import type { Box } from './label-box.js';
import { overlaps } from './label-box.js';
import { NEXT_PIN_CLASS } from './next-pin.js';
import { boxOf, isShown, pinMarkBoxes, playerBoxes } from './pin-boxes.js';

/* an exit that opens a map: after the bosses, before every other mark (MAP-558) */
export const OPENS_MAP_RANK = 1.75;
/** The class of a pin whose tap opens the map it leads to (MAP-518): set by `MapPinButton`. */
export const OPENS_MAP_CLASS = 'opens-map';

/* An enemy that is no boss, not spotlit and not Next: drawn under an exit that opens a map (MAP-559). */
export const isOrdinaryEnemy = (pin: HTMLElement): boolean =>
    pin.classList.contains('kind-enemy') &&
    !['is-live-boss', 'role-boss', 'is-spotlight', NEXT_PIN_CLASS].some(c =>
        pin.classList.contains(c),
    );

const isBoss = (pin: HTMLElement): boolean =>
    pin.classList.contains('role-boss') || pin.classList.contains('is-live-boss');

/** What an exit that opens a map adds to its label (MAP-559, MAP-561): the width without "Exit to "
 * (`.exit-to`), and the ordinary enemies' markers it may lie over. Nothing for any other pin. */
export function exitLook(
    pin: HTMLElement,
    width: number,
    enemyMarks: readonly Box[],
): { shortWidth?: number; over?: readonly Box[] } {
    if (!pin.classList.contains(OPENS_MAP_CLASS)) return {};
    const to = pin.querySelector('.exit-to');
    return { over: enemyMarks, ...(to ? { shortWidth: width - boxOf(to).width } : {}) };
}

/**
 * Marks, once the labels are placed (a bar's being shown depends on its pin's label side): a health
 * bar that lies over an exit that opens a map and not over the player goes under that exit
 * (`data-under-exit`, which the CSS lowers to 3; MAP-559; MAP-302 keeps a bar over the player's
 * arrow), and a boss whose marker lies over such an exit is drawn over it (`data-over-exit`; the
 * rest of the bosses keep their place in the stack, MAP-375).
 */
export function markExitOverlaps(viewport: HTMLElement, pins: readonly HTMLElement[]): void {
    const gates = pinMarkBoxes(pins.filter(pin => pin.classList.contains(OPENS_MAP_CLASS)));
    const player = playerBoxes(viewport);
    for (const bar of viewport.querySelectorAll<HTMLElement>('.enemy-bar-layer')) {
        const box = boxOf(bar);
        const under =
            isShown(bar) &&
            gates.some(g => overlaps(box, g)) &&
            !player.some(p => overlaps(box, p));
        if (under) bar.dataset.underExit = '';
        else delete bar.dataset.underExit;
    }
    for (const pin of pins.filter(isBoss)) {
        const over = pinMarkBoxes([pin]).some(m => gates.some(g => overlaps(m, g)));
        if (over) pin.dataset.overExit = '';
        else delete pin.dataset.overExit;
    }
}
