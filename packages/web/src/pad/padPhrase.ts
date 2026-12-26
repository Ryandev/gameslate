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

/** The press's names: a D-pad the row gives a direction is said with it ("D-pad down", PADREF-82). */
const pressNames = (pad: PadId, use: PadUse): string[] =>
    namesOf(pad, use.buttons).map(n =>
        n === 'D-pad' && use.withDirection !== undefined && use.with.length === 0
            ? `${n} ${sayDirection(use.withDirection)}`
            : n,
    );

/** The button(s) of the press itself, which a motion leads up to (PADREF-44). */
export const pressOf = (pad: PadId, use: PadUse): string => namesOf(pad, use.buttons).join(' or ');

/** Buttons that are leaned on, not tapped: no "single tap" beside them (PADREF-61). */
const DIRECTIONAL = ['dpad', 'stick', 'cstick'];
/** The PlayStation and Xbox sticks are L3 and R3, which are also the stick's click: moved is
 * directional, pressed in is a tap (PADREF-81). */
const CLICKABLE = ['L3', 'R3'];
const leaned = (use: PadUse) =>
    use.buttons.every(
        b =>
            DIRECTIONAL.includes(b) ||
            (CLICKABLE.includes(b) && !(use.when ?? []).includes('pressed in')),
    );

/** How the press is made, in a few small words under its picture: "single tap" for a plain press,
 * "double tap", "hold", then the row's other words ("in the air"). A press with a held button, a
 * motion or a direction input has no tap word of its own, and "tapped fast" is its own (PADREF-57,
 * PADREF-61). No game's name is in these words. */
export function captionOf(use: PadUse): string | null {
    const when = use.when ?? [];
    const double = when.includes('pressed again') || when.includes('tapped twice');
    const held = when.includes('held');
    const plain =
        !double &&
        !held &&
        !when.includes('tapped fast') &&
        use.with.length === 0 &&
        use.sequence === undefined &&
        !leaned(use);
    const rest = when.filter(w => w !== 'held' && w !== 'pressed again' && w !== 'tapped twice');
    const words = [
        ...(double ? ['double tap'] : []),
        ...(held ? [use.sequence === undefined ? 'hold' : 'hold, then let go'] : []),
        ...(plain ? ['single tap'] : []),
        ...rest,
    ];
    return words.length === 0 ? null : words.join(', ');
}

const sayDirection = (d: string) => d.replace(/-/g, ' and ');

/** The cell as a screen reader hears it: the motion, the press, what is held and which way, then
 * the caption's words ("Down, up, then Cross", "Cross twice, in the air", PADREF-62). */
export function spokenOf(pad: PadId, use: PadUse): string {
    const motion = (use.sequence ?? []).map(sayDirection);
    const press = `${pressNames(pad, use).join(' or ')}${pressedTwice(use) ? ' twice' : ''}`;
    const held = namesOf(pad, use.with).map(n =>
        n === 'D-pad' && use.withDirection !== undefined
            ? `${n} ${sayDirection(use.withDirection)}`
            : n,
    );
    const lead =
        motion.length === 0
            ? press
            : heldThrough(use)
              ? `${press}, hold, then ${motion.join(', ')}, then let go`
              : `${motion.join(', ')}, then ${press}`;
    /* "hold, then let go" is in the lead already, and "double tap" is "twice" */
    const caption = (captionOf(use) ?? '')
        .replace('hold, then let go', heldThrough(use) ? '' : 'hold, then let go')
        .split(', ')
        .filter(w => w !== '' && w !== 'double tap');
    const text = [held.length > 0 ? `${lead} plus ${held.join(' and ')}` : lead, ...caption].join(
        ', ',
    );
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Whether the press is made twice (a second press, a double tap). */
export const pressedTwice = (use: PadUse): boolean =>
    (use.when ?? []).some(w => w === 'pressed again' || w === 'tapped twice');

/** A motion made while the button is held, ending in letting go: the held press leads (PADREF-68). */
export const heldThrough = (use: PadUse): boolean =>
    use.sequence !== undefined && (use.when ?? []).includes('held');

/** Whether the use's own line only says what its picture does ("Cross"): then it is left out. */
export function repeatsPicture(pad: PadId, use: PadUse): boolean {
    /* a direction was drawn as an arrow, so the line says what the arrow does not */
    if (use.withDirection !== undefined && use.buttons.includes('dpad')) return false;
    const text = use.detail.trim().toLowerCase();
    const names = [...use.buttons, ...use.with].flatMap(id => [
        nameOf(pad, id).toLowerCase(),
        id.toLowerCase(),
    ]);
    return text === '' || names.includes(text);
}
