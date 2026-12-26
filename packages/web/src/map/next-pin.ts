/*
 * The mark for the pin NEXT names (MAP-388, MAP-389): its class, whose rule in the stylesheet draws
 * the second ring, and its label's words. Everything that draws or places the mark reads these, so
 * switching to a tag means changing this file, the one rule and nothing else.
 */

import type { Box } from './label-box.js';

export const NEXT_PIN_CLASS = 'is-next-pin';

/* The ring round the pin (the one rule in styles.css, `.is-next-pin::after`, keeps to this): it
 * reaches this far past the pin's box. */
export const NEXT_RING_PAD_PX = 7;

/** The box of the ring round a pin whose own box is `pin`: what every label treats as the pin (MAP-395). */
export function nextRingBox(pin: Box): Box {
    const width = pin.width + 2 * NEXT_RING_PAD_PX;
    const height = pin.height + 2 * NEXT_RING_PAD_PX;
    return {
        width,
        height,
        left: pin.left + pin.width / 2 - width / 2,
        top: pin.top + pin.height / 2 - height / 2,
    };
}

/** The pin NEXT names: whether the level lets its name show (`named`) or draws it as a "?". */
export type NextPin = 'named' | 'unnamed';

/** What the Next pin's label says (MAP-389): its name, or "Next" alone where the level keeps it back. */
export const nextLabel = (name: string, next: NextPin): string =>
    next === 'named' ? `Next: ${name}` : 'Next';
