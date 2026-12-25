import { PADS, type PadId, type PadUse } from '@gameslate/sdk';

/* What a use needs, in words for the box (PADREF-02, PADREF-06): "By itself", "In the air", and
 * buttons pressed together as "L1 + R1" (not "L1 while holding R1") unless the row says `held`. */

const nameOf = (pad: PadId, id: string) => PADS[pad].buttons.find(b => b.id === id)?.name ?? id;

/** The names of `ids`, a whole group (the N64's four C) said as the group's name. */
function namesOf(pad: PadId, ids: readonly string[]): string[] {
    const p = PADS[pad];
    const whole = p.groups.filter(g =>
        p.buttons.filter(b => b.group === g.id).every(b => ids.includes(b.id)),
    );
    const inWhole = (id: string) =>
        whole.some(g => p.buttons.some(b => b.id === id && b.group === g.id));
    return [
        ...whole.map(g => g.name),
        ...ids.filter(id => !inWhole(id)).map(id => nameOf(pad, id)),
    ];
}
const sentence = (words: readonly string[]) => {
    const text = words.join(', ');
    return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Buttons any of which does it: "L1 or R1", bracketed where it is part of a "+" (PADREF-51). */
const anyOf = (names: readonly string[]) =>
    names.length > 1 ? `(${names.join(' or ')})` : (names[0] ?? '');

/** The condition a use is done under: its buttons when it takes several, and its `when` words. */
export function conditionOf(pad: PadId, use: PadUse): string {
    const pressed = namesOf(pad, use.buttons);
    const held = namesOf(pad, use.with);
    const holding = use.when?.includes('held') === true && held.length > 0;
    const words = (use.when ?? []).filter(w => !(holding && w === 'held'));
    const parts = [
        ...(held.length > 0 && !holding ? [[anyOf(pressed), ...held].join(' + ')] : []),
        ...(held.length === 0 && pressed.length > 1 ? [pressed.join(' or ')] : []),
        ...(holding ? [`holding ${held.join(' and ')}`] : []),
        ...words,
    ];
    return parts.length === 0 ? 'By itself' : sentence(parts);
}

/** The button(s) of the press itself, which a motion leads up to (PADREF-44). */
export const pressOf = (pad: PadId, use: PadUse): string => namesOf(pad, use.buttons).join(' or ');

/** How the press is made, in a few small words under its picture: "single tap" for a plain press,
 * "hold", "double tap", then the row's other words ("in the air"). A press with a held button or a
 * motion has no tap word: its picture says it (PADREF-57). */
export function captionOf(use: PadUse): string | null {
    const when = use.when ?? [];
    const double = when.includes('pressed again') || when.includes('tapped twice');
    const tap = when.includes('held')
        ? 'hold'
        : double
          ? 'double tap'
          : use.with.length === 0 && use.sequence === undefined
            ? 'single tap'
            : null;
    const rest = when.filter(w => w !== 'held' && w !== 'pressed again' && w !== 'tapped twice');
    const words = [...(tap === null ? [] : [tap]), ...rest];
    return words.length === 0 ? null : words.join(', ');
}

/** Whether the press is made twice (a second press, a double tap). */
export const pressedTwice = (use: PadUse): boolean =>
    (use.when ?? []).some(w => w === 'pressed again' || w === 'tapped twice');
