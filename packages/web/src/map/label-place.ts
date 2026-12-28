/*
 * Greedy label placement (map-labels.ts's first half, moved out to keep that file's size down):
 * pure, on screen-pixel boxes.
 */

import { labelBox, overlaps, type Box } from './label-box.js';

export type LabelSide = 'right' | 'left' | 'below' | 'above' | 'hidden';

/** The words a label can take: whole, without "Exit to " (MAP-561), or on two lines (MAP-563). */
export type LabelForm = 'whole' | 'short' | 'lines';

export interface PinLabel {
    /** the pin the label hangs off */
    anchor: Box;
    width: number;
    height: number;
    /** the width of the shorter name tried where the whole has no side free (MAP-561) */
    shortWidth?: number;
    /** the size of the name on two lines, tried after the shorter one (MAP-563) */
    lines?: { width: number; height: number };
    /** markers this label may lie over, where no side is clear of them: drawn under it (MAP-559) */
    over?: readonly Box[];
    /** marks that open nothing, which it may lie over only where nothing else leaves it a side */
    overLast?: readonly Box[];
    /** what it keeps clear of while any side is, but may lie over beyond that (health bars) */
    avoid?: readonly Box[];
}

/** A label's place: its side, and the form of its name. */
export interface PlacedLabel<T extends PinLabel> {
    label: T;
    side: LabelSide;
    form: LabelForm;
}

const SIDES = ['right', 'left', 'below', 'above'] as const;

export const inside = (box: Box, bounds: Box): boolean =>
    box.left >= bounds.left &&
    box.top >= bounds.top &&
    box.left + box.width <= bounds.left + bounds.width &&
    box.top + box.height <= bounds.top + bounds.height;

/**
 * Greedy placement, first label first (the caller puts the ones that matter most first): each
 * takes the first side, right then left, below, above, that stays inside `bounds` and clears the
 * labels already placed and every obstacle (pins, bubbles, the player); with none free it's
 * hidden, so the map shows fewer labels rather than a pile of them.
 */
export function placeLabels<T extends PinLabel>(
    labels: readonly T[],
    obstacles: readonly Box[],
    bounds: Box,
): Array<PlacedLabel<T>> {
    const placed: Box[] = [];
    return labels.map(label => {
        const found = placeOne(label, { placed, obstacles, bounds });
        if (!found) return { label, side: 'hidden', form: 'whole' };
        placed.push(placedBox(label, found.side, found.form));
        return { label, ...found };
    });
}

/* Clear of everything first, in every form of the name; then over the markers it may lie over
 * (ordinary enemies), then over the marks that open nothing: a longer name over a mark only where
 * no shorter one has a clear side (MAP-559, MAP-561, MAP-563). */
function placeOne(
    label: PinLabel,
    room: { placed: readonly Box[]; obstacles: readonly Box[]; bounds: Box },
): { side: Exclude<LabelSide, 'hidden'>; form: LabelForm } | undefined {
    const forms: LabelForm[] = ['whole'];
    if (label.shortWidth !== undefined) forms.push('short');
    if (label.lines) forms.push('lines');
    const levels = [
        [...(label.avoid ?? [])],
        ...(label.over ? [label.over, [...label.over, ...(label.overLast ?? [])]] : []),
    ];
    for (const [level, lenient] of levels.entries()) {
        const taken = [...room.placed, ...obstaclesOf(room.obstacles, level === 0 ? [] : lenient)];
        const avoided = level === 0 ? lenient : [];
        for (const form of forms) {
            const side = freeSide(label, sizeOf(label, form), {
                taken: [...taken, ...avoided],
                bounds: room.bounds,
            });
            if (side) return { side, form };
        }
    }
    return undefined;
}

const sizeOf = (label: PinLabel, form: LabelForm): { width: number; height: number } => {
    if (form === 'short' && label.shortWidth !== undefined)
        return { width: label.shortWidth, height: label.height };
    return (form === 'lines' && label.lines) || label;
};

/** The box a placed label takes: that of the form of its name drawn. */
export const placedBox = (
    label: PinLabel,
    side: Exclude<LabelSide, 'hidden'>,
    form: LabelForm,
): Box => labelBox(label.anchor, sizeOf(label, form), side);

const sameBox = (a: Box, b: Box): boolean =>
    a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

/* the obstacles a label keeps clear of: all but the markers it may lie over (MAP-559) */
const obstaclesOf = (obstacles: readonly Box[], over: readonly Box[]): Box[] =>
    obstacles.filter(o => !over.some(b => sameBox(b, o)));

/* the first side where a label of this size stays inside the bounds and clear of `taken` */
const freeSide = (
    label: PinLabel,
    size: { width: number; height: number },
    room: { taken: readonly Box[]; bounds: Box },
) =>
    SIDES.find(s => {
        const box = labelBox(label.anchor, size, s);
        return inside(box, room.bounds) && !room.taken.some(t => overlaps(box, t));
    });
