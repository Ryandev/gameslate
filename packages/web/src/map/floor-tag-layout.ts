import { labelBox, overlaps, type Box } from './label-box.js';

/*
 * Where each floor tag goes so that a tap on any one is that tag's own (MAP-369). Pure: boxes are
 * screen pixels, measured by the caller. A tag is a dot at its way and a label hanging off it; its
 * tap area is the label's box and a pad round it.
 */

/** How far a tag's tap area reaches round its label, as `.map-floor-label::after` draws it. */
export const TAP_PAD = 8;

/* the smallest pad round a dot: none, its own 8 px */
const MIN_DOT_PAD = 0;

/** A tag to place: its dot's box, and the size of its label. */
export interface TagToPlace {
    anchor: Box;
    width: number;
    height: number;
}

export type TagSide = 'right' | 'left' | 'below' | 'above' | 'dot';

export interface TagPlace {
    anchor: Box;
    side: TagSide;
    /** how far the label is moved down (up when negative) along its side, to clear a neighbour */
    shift: number;
    /** the label's box; for a dot, its tap area */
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
 * The tags in the order given (the ones that matter first): each takes the first spot, its label
 * to the right, left, below, above its dot and then right and left moved a label's height up and
 * down, whose label stays on the map and clears the obstacles, whose tap area clears every tap
 * area placed and covers no other tag's dot. A tag with no such spot keeps its dot only, with a
 * tap area round it as large as the other dots and tap areas leave (up to the pad): the words are dropped, never
 * the way, and never a tap that lands on another tag.
 */
export function layoutTags(
    tags: readonly TagToPlace[],
    obstacles: readonly Box[],
    bounds: Box,
): TagPlace[] {
    const placed: Box[] = [];
    return tags.map((t, i) => {
        const others = tags.filter((_, j) => j !== i).map(o => o.anchor);
        const size = { width: t.width, height: t.height };
        const rows = [0, -(t.height + 2 * TAP_PAD), t.height + 2 * TAP_PAD];
        const tries = [
            ...(['right', 'left', 'below', 'above'] as const).map(side => ({ side, shift: 0 })),
            ...(['right', 'left'] as const).flatMap(side =>
                rows.slice(1).map(shift => ({ side, shift })),
            ),
        ];
        for (const { side, shift } of tries) {
            const base = labelBox(t.anchor, size, side);
            const label = { ...base, top: base.top + shift };
            const tap = grow(label, TAP_PAD);
            const free =
                within(label, bounds) &&
                !obstacles.some(o => overlaps(label, o)) &&
                !placed.some(p => overlaps(tap, p)) &&
                !others.some(o => overlaps(tap, o));
            if (!free) continue;
            placed.push(tap);
            return { anchor: t.anchor, side, shift, label, tap };
        }
        let pad = TAP_PAD;
        let tap = grow(t.anchor, pad);
        const clear = (b: Box) =>
            !placed.some(p => overlaps(b, p)) && !others.some(o => overlaps(b, o));
        while (pad > MIN_DOT_PAD && !clear(tap)) tap = grow(t.anchor, --pad);
        placed.push(tap);
        return { anchor: t.anchor, side: 'dot', shift: 0, label: tap, tap };
    });
}
