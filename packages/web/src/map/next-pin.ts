/*
 * The mark for the pin NEXT names (MAP-388, MAP-389): its class, whose rule in the stylesheet draws
 * the second ring, and its label's words. Everything that draws or places the mark reads these, so
 * switching to a tag means changing this file, the one rule and nothing else.
 */

export const NEXT_PIN_CLASS = 'is-next-pin';

/** The pin NEXT names: whether the level lets its name show (`named`) or draws it as a "?". */
export type NextPin = 'named' | 'unnamed';

/** What the Next pin's label says (MAP-389): its name, or "Next" alone where the level keeps it back. */
export const nextLabel = (name: string, next: NextPin): string =>
    next === 'named' ? `Next: ${name}` : 'Next';
