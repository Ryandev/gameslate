import { PAD_UNITS } from './padLayout.js';
import { PADS, guardNotNull, type PadButton, type PadId, type PadUse } from '@mabelguide/sdk';

/* The labels of a pad (PADREF-01, PADREF-02): one per button that does something, buttons whose
 * lines end at the same place sharing one (the N64's left and right C). The sdk holds the pad and
 * the uses (ref-pad.ts); this joins them for the drawing. */

export interface PadLabel {
    /** the first button's id */
    key: string;
    /** the pad's buttons this label stands for */
    buttons: readonly PadButton[];
    /** "B", or "Left and right C" for two buttons sharing a line */
    name: string;
    /** the tap target a tap on the label opens: the group's id, or the button's own */
    target: string;
    /** the button the line starts at: the one nearest the edge */
    anchor: PadButton;
    /** the shown uses of its buttons, each once */
    uses: readonly PadUse[];
}

/** "Left C" and "Right C" read "Left and right C": the last word is said once. */
export function joinedName(names: readonly string[]): string {
    if (names.length < 2) return names[0] ?? '';
    const tails = names.map(n => n.split(' ').slice(-1)[0]);
    if (!names.every(n => n.includes(' ')) || new Set(tails).size !== 1) return names.join(' and ');
    const heads = names.map((n, i) => {
        const head = n.slice(0, n.length - (tails[i]?.length ?? 0) - 1);
        return i === 0 ? head : head.toLowerCase();
    });
    return `${heads.join(' and ')} ${tails[0]}`;
}

const lineEnd = (b: PadButton) => b.route[b.route.length - 1] ?? [b.x, b.y];

/** How far a button is from the edge its line runs to: smaller is nearer. */
function edgeGap(b: PadButton): number {
    switch (b.side) {
        case 'left':
            return b.x;
        case 'right':
            return PAD_UNITS - b.x;
        case 'top':
            return b.y;
        case 'bottom':
            return -b.y;
    }
}

/** The pad's buttons by the line their label hangs on: most alone, two whose lines end together as one. */
export function padLines(pad: PadId): PadButton[][] {
    const lines = new Map<string, PadButton[]>();
    for (const b of PADS[pad].buttons) {
        const [ex, ey] = lineEnd(b);
        const key = `${b.side}:${ex}:${ey}`;
        lines.set(key, [...(lines.get(key) ?? []), b]);
    }
    return [...lines.values()];
}

/** The labels of `pad` whose buttons have shown uses, in the pad's order. Buttons whose lines
 * end together share a line, and it starts at the one nearest the edge even if that one does
 * nothing: a line from the other would run through it (PADREF-04). */
export function padLabels(
    pad: PadId,
    byButton: ReadonlyMap<string, readonly PadUse[]>,
): PadLabel[] {
    return padLines(pad).flatMap(members => {
        const buttons = members.filter(b => (byButton.get(b.id)?.length ?? 0) > 0);
        const anchor = [...members].sort((a, b) => edgeGap(a) - edgeGap(b))[0];
        guardNotNull(anchor, 'a label with no button');
        const first = buttons[0];
        if (first === undefined) return [];
        return [
            {
                key: first.id,
                buttons,
                name: joinedName(buttons.map(b => b.name)),
                target: first.group ?? first.id,
                anchor,
                uses: [...new Set(buttons.flatMap(b => byButton.get(b.id) ?? []))],
            },
        ];
    });
}

/** Whether a button's picture alone says which button it is: it has a letter, an arrow or a symbol, or
 * a shape of its own. A plain round button, and a stick on a pad with two, don't (PADREF-90). */
export function pictureSays(pad: PadId, b: PadButton): boolean {
    const shapeOf = (x: PadButton) => x.shapes.map(s => `${s.kind}:${s.tag}`).join();
    if (b.shapes.some(s => s.kind === 'letter' || s.kind === 'solid' || s.kind === 'line'))
        return true;
    if (b.shapes.some(s => s.tag !== 'circle')) return true;
    return (
        b.shapes.length > 1 &&
        !PADS[pad].buttons.some(o => o.id !== b.id && shapeOf(o) === shapeOf(b))
    );
}

/** The label's words for the name: "Z, underneath" for a button under the pad (PADREF-09). */
export const labelName = (l: PadLabel) =>
    l.anchor.layer === 'underneath' ? `${l.name}, underneath` : l.name;
