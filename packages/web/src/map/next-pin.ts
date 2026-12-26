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
/* ...and is at least this wide and tall, so the ring round a small "?" dot is as big as a full pin's
 * (a 28 px token + 2 x 7) and easy to find (MAP-398). */
export const NEXT_RING_MIN_PX = 42;

/** The box of the ring round a pin whose own box is `pin`: what every label treats as the pin (MAP-395). */
export function nextRingBox(pin: Box): Box {
    const width = Math.max(pin.width + 2 * NEXT_RING_PAD_PX, NEXT_RING_MIN_PX);
    const height = Math.max(pin.height + 2 * NEXT_RING_PAD_PX, NEXT_RING_MIN_PX);
    return {
        width,
        height,
        left: pin.left + pin.width / 2 - width / 2,
        top: pin.top + pin.height / 2 - height / 2,
    };
}

/** The pin NEXT names: whether the level lets its name show (`named`) or draws it as a "?". */
export type NextPin = 'named' | 'unnamed';

/* The parts of "Next: <name>" as the page draws them, so the label pass can show fewer (MAP-426):
 * the whole, the name alone (`data-next-form="name"`) or "Next" alone (`"word"`). */
export const NEXT_WORD_CLASS = 'next-word';
export const NEXT_COLON_CLASS = 'next-colon';
export const NEXT_NAME_CLASS = 'next-name';
/* a name of two words or more is drawn in halves with a break between (`splitName`), for the
 * form on two lines (`data-next-form="lines"`, MAP-426) */
export const NEXT_FIRST_CLASS = 'next-a';
export const NEXT_BREAK_CLASS = 'next-br';
export const NEXT_SECOND_CLASS = 'next-b';
export type NextForm = 'full' | 'name' | 'lines' | 'word';

/**
 * Where a name breaks to go on two lines: between the words, as near the middle (by letters) as
 * they allow; null for a name of one word, which has no such form.
 */
export function splitName(name: string): [string, string] | null {
    const words = name.split(/\s+/).filter(w => w !== '');
    let best: { at: number; gap: number } | undefined;
    for (let at = 1; at < words.length; at++) {
        const gap = Math.abs(
            words.slice(0, at).join(' ').length - words.slice(at).join(' ').length,
        );
        if (!best || gap < best.gap) best = { at, gap };
    }
    return best ? [words.slice(0, best.at).join(' '), words.slice(best.at).join(' ')] : null;
}

/** What the Next pin's label says (MAP-389): its name, or "Next" alone where the level keeps it back. */
export const nextLabel = (name: string, next: NextPin): string =>
    next === 'named' ? `Next: ${name}` : 'Next';
