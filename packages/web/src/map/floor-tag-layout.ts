import { labelBox, overlaps, type Box } from './label-box.js';

/*
 * Where each floor tag goes so that a tap on any one is that tag's own (MAP-369). Pure: boxes are
 * screen pixels, measured by the caller. A sign is a dot at its way and a label hanging off it,
 * in three forms in turn: its words ("To 4F"), the same arrow and floor name without "To", and
 * where neither fits the arrow alone in a small round mark on the dot. Its tap area is the label's
 * box and a pad round it, or for a mark a square of `MARK_TAP` over its dot, moved off its
 * neighbours where they stand too near for one in the middle (MAP-491).
 */

/** How far a tag's tap area reaches round its label, as `.map-floor-label::after` draws it. */
export const TAP_PAD = 8;

/** The tap square of a mark where no neighbour's box stops it: 8 px dot and the pad each side. */
export const MARK_TAP = 8 + 2 * TAP_PAD;

/** A tag to place: its dot's box, and the size of its label in each form. */
export interface TagToPlace {
    anchor: Box;
    /** the words as drawn ("To 4F") */
    width: number;
    /** the arrow and the floor name alone ("4F"): the same words less "To"; absent: no shorter form */
    shortWidth?: number;
    height: number;
}

export type TagForm = 'full' | 'short' | 'mark';
export type TagSide = 'right' | 'left' | 'below' | 'above' | 'mark';

export interface TagPlace {
    anchor: Box;
    form: TagForm;
    side: TagSide;
    /** the label's box; for a mark, its tap square */
    label: Box;
    /** where a tap is this tag's */
    tap: Box;
}

const grow = (b: Box, pad: number): Box => ({
    left: b.left - pad,
    top: b.top - pad,
    width: b.width + 2 * pad,
    height: b.height + 2 * pad,
});

const within = (box: Box, bounds: Box): boolean =>
    box.left >= bounds.left &&
    box.top >= bounds.top &&
    box.left + box.width <= bounds.left + bounds.width &&
    box.top + box.height <= bounds.top + bounds.height;

/** The pad a worded sign gets before the marks grow: its label, 22 px high, is then over 24. */
const LABEL_FIRST_PAD = 2;

/** How much a mark's square grows at a time: a pixel on each side. */
const GROW_STEP = 2;

/* How much of `a` lies under `b`, in square pixels. */
const sharedArea = (a: Box, b: Box): number =>
    Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));

/** The square of this size over the dot that is clear of `taken`: the one least under `covers`, then
 * nearest the dot's middle. */
function squareOver(
    dot: Box,
    size: number,
    { taken, covers }: { taken: readonly Box[]; covers: readonly Box[] },
): Box | undefined {
    const spare = Math.round(size - dot.width);
    const shifts = Array.from({ length: spare + 1 }, (_, i) => i);
    return shifts
        .flatMap(dx =>
            shifts.map(dy => ({
                box: { left: dot.left - dx, top: dot.top - dy, width: size, height: size },
                off: Math.hypot(dx - spare / 2, dy - spare / 2),
            })),
        )
        .filter(({ box }) => !taken.some(t => overlaps(box, t)))
        .map(s => ({ ...s, hidden: covers.reduce((sum, c) => sum + sharedArea(s.box, c), 0) }))
        .sort((a, b) => a.hidden - b.hidden || a.off - b.off)[0]?.box;
}

/**
 * Grows the marks' tap squares, a step at a time and in turn so none starves the next, until each is
 * `MARK_TAP` or no larger square over its dot is clear of the other signs (MAP-491).
 */
function growMarks(places: readonly TagPlace[], covers: readonly Box[]): void {
    let grew = true;
    while (grew) {
        grew = false;
        for (const p of places) {
            if (p.form !== 'mark' || p.tap.width >= MARK_TAP) continue;
            /* a worded sign's dot under this mark is covered by it already, and takes no tap: two
             * ways at one spot, one with its words */
            const taken = places
                .filter(o => o !== p)
                .flatMap(o =>
                    o.form !== 'mark' && overlaps(o.anchor, p.anchor) ? [o.tap] : [o.tap, o.anchor],
                );
            const bigger = squareOver(p.anchor, p.tap.width + GROW_STEP, {
                taken,
                covers,
            });
            if (!bigger) continue;
            p.tap = bigger;
            grew = true;
        }
    }
}

/* Grows the worded signs' tap areas a pixel at a time, in turn, to `most` round the label. */
function growLabels(places: readonly TagPlace[], most: number): void {
    for (let pad = 1; pad <= most; pad++) {
        for (const p of places) {
            if (p.form === 'mark') continue;
            const bigger = grow(p.label, pad);
            const clear = !places.some(
                o => o !== p && (overlaps(bigger, o.tap) || overlaps(bigger, o.anchor)),
            );
            if (clear) p.tap = bigger;
        }
    }
}

/**
 * The signs in the order given (the ones that matter first), in two passes. First each takes the
 * first spot, its words to the right, left, below, above its dot, then the shorter form on those
 * sides, whose label stays on the map and clears the obstacles, the labels placed and every other
 * sign's dot; with none, a round mark on the dot. Then the tap areas grow as far as the other signs'
 * dots and tap areas leave room, the marks' before the worded signs' last few pixels (those are large
 * enough without them): nothing is dropped, and no tap lands on another sign. `covers` are what
 * lies over a mark and takes the taps there (the groups' counts, MAP-375).
 */
export function layoutTags(
    tags: readonly TagToPlace[],
    obstacles: readonly Box[],
    bounds: Box,
    covers: readonly Box[] = [],
): TagPlace[] {
    const placed: Box[] = [];
    const places: TagPlace[] = tags.map((t, i) => {
        const others = tags.filter((_, j) => j !== i).map(o => o.anchor);
        const forms: Array<{ form: TagForm; width: number }> = [
            { form: 'full' as const, width: t.width },
            ...(t.shortWidth !== undefined && t.shortWidth < t.width
                ? [{ form: 'short' as const, width: t.shortWidth }]
                : []),
        ];
        for (const { form, width } of forms) {
            for (const side of ['right', 'left', 'below', 'above'] as const) {
                const label = labelBox(t.anchor, { width, height: t.height }, side);
                const free =
                    within(label, bounds) &&
                    !obstacles.some(o => overlaps(label, o)) &&
                    !placed.some(p => overlaps(label, p)) &&
                    !others.some(o => overlaps(label, o));
                if (!free) continue;
                placed.push(label);
                return { anchor: t.anchor, form, side, label, tap: label };
            }
        }
        placed.push(t.anchor);
        return { anchor: t.anchor, form: 'mark', side: 'mark', label: t.anchor, tap: t.anchor };
    });
    growLabels(places, LABEL_FIRST_PAD);
    growMarks(places, covers);
    growLabels(places, TAP_PAD);
    return places.map(p => (p.form === 'mark' ? { ...p, label: p.tap } : p));
}
