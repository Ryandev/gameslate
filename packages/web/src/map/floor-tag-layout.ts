import { labelBox, overlaps, type Box } from './label-box.js';

/*
 * Where each floor tag goes so that a tap on any one is that tag's own (MAP-369). Pure: boxes are
 * screen pixels, measured by the caller. A sign is a dot at its way and a label hanging off it,
 * in three forms in turn: its words ("To 4F"), the same arrow and floor name without "To", and
 * where neither fits the arrow alone in a small round mark on the dot. Its tap area is the label's
 * box and a pad round it, or for a mark a square of `MARK_TAP` where nothing stops it.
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

/**
 * The signs in the order given (the ones that matter first), in two passes. First each takes the
 * first spot, its words to the right, left, below, above its dot, then the shorter form on those
 * sides, whose label stays on the map and clears the obstacles, the labels placed and every other
 * sign's dot; with none, a round mark on the dot. Then every tap area grows a pixel at a time, in
 * turn, from its label (or dot) to `TAP_PAD` round it (a mark's to `MARK_TAP`), each as far as the
 * other signs' dots and tap areas leave room: nothing is dropped, and no tap lands on another sign.
 */
export function layoutTags(
    tags: readonly TagToPlace[],
    obstacles: readonly Box[],
    bounds: Box,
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
    for (let pad = 1; pad <= TAP_PAD; pad++) {
        places.forEach((p, i) => {
            const bigger = grow(p.form === 'mark' ? p.anchor : p.label, pad);
            const clear = !places.some(
                (o, j) => j !== i && (overlaps(bigger, o.tap) || overlaps(bigger, o.anchor)),
            );
            if (clear) p.tap = bigger;
        });
    }
    return places.map(p => (p.form === 'mark' ? { ...p, label: p.tap } : p));
}
