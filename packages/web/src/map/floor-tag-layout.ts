import { labelBox, overlaps, type Box } from './label-box.js';

/*
 * Where each floor tag goes so that a tap on any one is that tag's own (MAP-369). Pure: boxes are
 * screen pixels, measured by the caller. A sign is a dot at its way and a label hanging off it,
 * in three forms in turn: its words ("To 4F"), the same arrow and floor name without "To", and
 * where neither fits the arrow alone in a small round mark on the dot. Its tap area is the label's
 * box and a pad round it, or for a mark a square of `MARK_TAP` over its dot, moved off its
 * neighbours where they stand too near for one in the middle (MAP-541).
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

/** What lies on the map near the marks, apart from the other signs. */
export interface MarkSurroundings {
    /** lie over a mark and take the taps there (the groups' counts, MAP-375) */
    counts: readonly Box[];
    /** lie under it, and lose the taps its square covers */
    pins: readonly Box[];
}

/* How much of `a` lies under `b`, in square pixels. */
const sharedArea = (a: Box, b: Box): number =>
    Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));

const sharedWith = (box: Box, others: readonly Box[]): number =>
    others.reduce((sum, o) => sum + sharedArea(box, o), 0);

const middleOf = (b: Box): Box => ({
    left: b.left + b.width / 2,
    top: b.top + b.height / 2,
    width: 0,
    height: 0,
});

/* worked out once a size: the Map lays its signs out on every render */
const shiftsMade = new Map<number, ReadonlyArray<readonly [number, number]>>();

/** Where a square may lie over a dot `spare` px smaller: how far its left and top edges are before
 * the dot's, the middle first. */
function shiftsOf(spare: number): ReadonlyArray<readonly [number, number]> {
    const made = shiftsMade.get(spare);
    if (made) return made;
    const reach = Array.from({ length: spare + 1 }, (_, i) => i);
    const off = ([dx, dy]: readonly [number, number]) => Math.hypot(dx - spare / 2, dy - spare / 2);
    const shifts = reach
        .flatMap(dx => reach.map(dy => [dx, dy] as const))
        .sort((a, b) => off(a) - off(b));
    shiftsMade.set(spare, shifts);
    return shifts;
}

/** A mark on its way to its tap square, with only what lies near enough to matter to it. */
interface Growing {
    place: TagPlace;
    /** the other signs whose tap area may meet this one's */
    signs: readonly TagPlace[];
    counts: readonly Box[];
    pins: readonly Box[];
    /** the middles of the pins its square never covers */
    pinMiddles: readonly Box[];
}

/** The squares of this size over the mark's dot that may be its tap area, the middle first: clear of
 * the other signs and of every pin's middle. */
function* freeSquares({ place, signs, pinMiddles }: Growing, size: number): Generator<Box> {
    const { anchor } = place;
    /* a worded sign's dot under this mark is covered by it already, and takes no tap: two ways at
     * one spot, one with its words */
    const taken = signs.flatMap(o =>
        o.form !== 'mark' && overlaps(o.anchor, anchor) ? [o.tap] : [o.tap, o.anchor],
    );
    for (const [dx, dy] of shiftsOf(Math.round(size - anchor.width))) {
        const box = { left: anchor.left - dx, top: anchor.top - dy, width: size, height: size };
        if (taken.some(t => overlaps(box, t)) || pinMiddles.some(m => overlaps(box, m))) continue;
        yield box;
    }
}

/* Grows the squares a step at a time and in turn, so none starves the next, until each is `MARK_TAP`
 * or has no larger one free; says whether any grew. */
function growInTurn(marks: readonly Growing[]): boolean {
    let growing = marks.filter(m => m.place.tap.width < MARK_TAP);
    let grew = false;
    while (growing.length > 0) {
        growing = growing.filter(m => {
            const [bigger] = freeSquares(m, m.place.tap.width + GROW_STEP);
            if (!bigger) return false;
            m.place.tap = bigger;
            grew = true;
            return bigger.width < MARK_TAP;
        });
    }
    return grew;
}

/* Moves a mark's square, at the size it has, to where the fewest of its taps go to a count over it,
 * then where it takes the fewest from the pins, then nearest its dot's middle. */
function settle(mark: Growing): void {
    const { place, counts, pins } = mark;
    let best: { box: Box; lost: number; stolen: number } | null = null;
    for (const box of freeSquares(mark, place.tap.width)) {
        const [lost, stolen] = [sharedWith(box, counts), sharedWith(box, pins)];
        if (!best || lost < best.lost || (lost === best.lost && stolen < best.stolen))
            best = { box, lost, stolen };
        if (lost === 0 && stolen === 0) break;
    }
    if (best) place.tap = best.box;
}

/** Gives each mark its tap square (MAP-541). */
function growMarks(places: readonly TagPlace[], around: MarkSurroundings): void {
    const marks = places.flatMap((place): Growing[] => {
        if (place.form !== 'mark') return [];
        const reach = grow(place.anchor, MARK_TAP - place.anchor.width);
        const pins = around.pins.filter(p => overlaps(reach, p));
        return [
            {
                place,
                signs: places.filter(
                    o =>
                        o !== place &&
                        /* a worded sign's dot may be near while its words hang away */
                        (overlaps(reach, o.anchor) ||
                            overlaps(
                                reach,
                                o.form === 'mark'
                                    ? grow(o.anchor, MARK_TAP - o.anchor.width)
                                    : grow(o.label, LABEL_FIRST_PAD),
                            )),
                ),
                counts: around.counts.filter(c => overlaps(reach, c)),
                pins,
                /* a pin right under the dot is covered whatever the square */
                pinMiddles: pins.map(middleOf).filter(m => !overlaps(place.anchor, m)),
            },
        ];
    });
    /* a square that moved may have left room for another to grow */
    while (growInTurn(marks)) marks.forEach(settle);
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
 * enough without them): nothing is dropped, and no tap lands on another sign.
 */
export function layoutTags(
    tags: readonly TagToPlace[],
    obstacles: readonly Box[],
    bounds: Box,
    around: MarkSurroundings = { counts: [], pins: [] },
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
    growMarks(places, around);
    growLabels(places, TAP_PAD);
    return places.map(p => (p.form === 'mark' ? { ...p, label: p.tap } : p));
}
