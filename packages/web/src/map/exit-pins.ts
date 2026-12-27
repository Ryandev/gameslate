/*
 * What an exit that opens a map (MAP-518) adds to the label pass and to the stacking (MAP-558 to
 * MAP-561, #839). Kept out of map-labels.ts, which was already long.
 */

import type { Box } from './label-box.js';
import type { PinLabel } from './label-place.js';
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

/** The marks a gate's name may have to lie over, and the health bars it keeps clear of while it can. */
export interface ExitMarks {
    /** ordinary enemies' markers */
    enemies: readonly Box[];
    /** marks of exits that open nothing */
    holes: readonly Box[];
    bars: readonly Box[];
}

export function exitMarks(viewport: HTMLElement, pins: readonly HTMLElement[]): ExitMarks {
    return {
        enemies: pinMarkBoxes(pins.filter(isOrdinaryEnemy)),
        holes: pinMarkBoxes(
            pins.filter(
                p => p.classList.contains('kind-exit') && !p.classList.contains(OPENS_MAP_CLASS),
            ),
        ),
        bars: [...viewport.querySelectorAll<HTMLElement>('.enemy-bar-layer')]
            .filter(isShown)
            .map(boxOf),
    };
}

/** What an exit that opens a map adds to its label (MAP-559, MAP-561, MAP-563): the width without
 * "Exit to " (`.exit-to`), its size on two lines (`.exit-first`, `.exit-second`), and what it may lie
 * over. Nothing for any other pin. */
export function exitLook(
    pin: HTMLElement,
    size: { width: number; height: number },
    marks: ExitMarks,
): Pick<PinLabel, 'shortWidth' | 'lines' | 'over' | 'overLast' | 'avoid'> {
    if (!pin.classList.contains(OPENS_MAP_CLASS)) return {};
    const to = pin.querySelector('.exit-to');
    const [first, second] = [pin.querySelector('.exit-first'), pin.querySelector('.exit-second')];
    return {
        over: marks.enemies,
        overLast: marks.holes,
        avoid: marks.bars,
        ...(to ? { shortWidth: size.width - boxOf(to).width } : {}),
        ...(first && second
            ? {
                  lines: {
                      width: Math.max(boxOf(first).width, boxOf(second).width),
                      height: size.height * 2,
                  },
              }
            : {}),
    };
}

/**
 * Marks, once the labels are placed (a bar's being shown depends on its pin's label side): a health
 * bar that lies over an exit that opens a map, or its name, and not over the player goes under that exit
 * (`data-under-exit`, which the CSS lowers to 3; MAP-559; MAP-302 keeps a bar over the player's
 * arrow), and a boss whose marker lies over such an exit is drawn over it (`data-over-exit`; the
 * rest of the bosses keep their place in the stack, MAP-375).
 */
export function markExitOverlaps(viewport: HTMLElement, pins: readonly HTMLElement[]): void {
    const gates = pinMarkBoxes(pins.filter(pin => pin.classList.contains(OPENS_MAP_CLASS)));
    const player = playerBoxes(viewport);
    const names = pins.flatMap(pin => {
        const tag = pin.querySelector('.landmark-tag');
        return pin.classList.contains(OPENS_MAP_CLASS) &&
            tag &&
            isShown(tag) &&
            pin.dataset.labelSide !== 'hidden'
            ? [boxOf(tag)]
            : [];
    });
    for (const bar of viewport.querySelectorAll<HTMLElement>('.enemy-bar-layer')) {
        const box = boxOf(bar);
        const under =
            isShown(bar) &&
            [...gates, ...names].some(g => overlaps(box, g)) &&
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
