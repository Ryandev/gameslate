/*
 * Greedy label placement (map-labels.ts's first half, moved out to keep that file's size down):
 * pure, on screen-pixel boxes.
 */

import { labelBox, overlaps, type Box } from './label-box.js';

export type LabelSide = 'right' | 'left' | 'below' | 'above' | 'hidden';

export interface PinLabel {
    /** the pin the label hangs off */
    anchor: Box;
    width: number;
    height: number;
    /** the width of the shorter name tried where the whole has no side free (MAP-561) */
    shortWidth?: number;
    /** markers this label may lie over: they are drawn under it (MAP-559) */
    over?: readonly Box[];
}

/** A label's place: its side, and whether it takes the shorter name. */
export interface PlacedLabel<T extends PinLabel> {
    label: T;
    side: LabelSide;
    short: boolean;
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
        const fits = (size: { width: number; height: number }) =>
            freeSide(label, size, { taken: [...placed, ...obstaclesOf(label, obstacles)], bounds });
        const whole = fits(label);
        const shorter =
            whole === undefined && label.shortWidth !== undefined
                ? fits({ width: label.shortWidth, height: label.height })
                : undefined;
        const side = whole ?? shorter;
        if (!side) return { label, side: 'hidden', short: false };
        const short = whole === undefined;
        placed.push(placedBox(label, side, short));
        return { label, side, short };
    });
}

/** The box a placed label takes: the shorter name's where that is the one drawn. */
export const placedBox = (
    label: PinLabel,
    side: Exclude<LabelSide, 'hidden'>,
    short: boolean,
): Box =>
    labelBox(
        label.anchor,
        short && label.shortWidth !== undefined ? { ...label, width: label.shortWidth } : label,
        side,
    );

const sameBox = (a: Box, b: Box): boolean =>
    a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

/* the obstacles a label keeps clear of: all but the markers it may lie over (MAP-559) */
const obstaclesOf = (label: PinLabel, obstacles: readonly Box[]): Box[] =>
    obstacles.filter(o => !label.over?.some(b => sameBox(b, o)));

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
