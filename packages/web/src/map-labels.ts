/*
 * Pin label collisions: where each shown label goes so it covers no other label, no pin, no
 * group bubble and not the player. Pure: boxes are screen pixels, measured by the caller.
 */

export interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
}

export type LabelSide = 'right' | 'left' | 'below' | 'above' | 'hidden';

export interface PinLabel {
    id: string;
    /** the pin the label hangs off */
    anchor: Box;
    width: number;
    height: number;
}

/* The label's gap from its pin, as `.landmark-tag` draws it (margin-left: 5px). */
const SIDE_GAP_PX = 5;
const STACK_GAP_PX = 2;
const SIDES = ['right', 'left', 'below', 'above'] as const;

/** Where a label of this size sits on one side of its pin, as the CSS for that side places it. */
export function labelBox(
    anchor: Box,
    size: { width: number; height: number },
    side: Exclude<LabelSide, 'hidden'>,
): Box {
    const midY = anchor.top + anchor.height / 2 - size.height / 2;
    const midX = anchor.left + anchor.width / 2 - size.width / 2;
    switch (side) {
        case 'right':
            return { ...size, left: anchor.left + anchor.width + SIDE_GAP_PX, top: midY };
        case 'left':
            return { ...size, left: anchor.left - SIDE_GAP_PX - size.width, top: midY };
        case 'below':
            return { ...size, left: midX, top: anchor.top + anchor.height + STACK_GAP_PX };
        case 'above':
            return { ...size, left: midX, top: anchor.top - STACK_GAP_PX - size.height };
    }
}

/* Touching edges don't count: labels may sit flush. */
export const overlaps = (a: Box, b: Box): boolean =>
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height;

const inside = (box: Box, bounds: Box): boolean =>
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
export function placeLabels(
    labels: readonly PinLabel[],
    obstacles: readonly Box[],
    bounds: Box,
): Map<string, LabelSide> {
    const placed: Box[] = [];
    const sides = new Map<string, LabelSide>();
    for (const label of labels) {
        const side = SIDES.find(s => {
            const box = labelBox(label.anchor, label, s);
            return (
                inside(box, bounds) &&
                !placed.some(p => overlaps(box, p)) &&
                !obstacles.some(o => overlaps(box, o))
            );
        });
        if (side) placed.push(labelBox(label.anchor, label, side));
        sides.set(label.id, side ?? 'hidden');
    }
    return sides;
}

const boxOf = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
};

const isShown = (el: Element) => el.getClientRects().length > 0;

const spotRank = (pin: HTMLElement) => (pin.classList.contains('is-spotlight') ? 0 : 1);

/**
 * Runs `placeLabels` over the pins drawn in `viewport` and marks each pin's side
 * (`data-label-side`, which the CSS follows). Measures everything first, then writes: a side only
 * moves the absolutely placed tag, so no write changes what was measured.
 */
export function arrangePinLabels(viewport: HTMLElement): void {
    const pins = [...viewport.querySelectorAll<HTMLElement>('.map-landmark')];
    const markers = pins.flatMap(pin => (pin.firstElementChild ? [pin.firstElementChild] : []));
    const player = viewport.querySelector<HTMLElement>('.player-pin');
    const obstacles = [
        ...markers,
        ...viewport.querySelectorAll('.map-cluster'),
        ...(player && player.style.opacity !== '0' ? [player] : []),
    ]
        .filter(isShown)
        .map(boxOf);
    /* spotlit pins first, then the rest top-most first (priority pins are drawn last) */
    const ordered = [...pins].reverse().sort((a, b) => spotRank(a) - spotRank(b));
    const labels = ordered.flatMap((pin, i) => {
        const tag = pin.querySelector('.landmark-tag');
        if (!tag || !isShown(tag)) return [];
        const { width, height } = boxOf(tag);
        return [{ id: String(i), anchor: boxOf(pin), width, height, pin }];
    });
    const sides = placeLabels(labels, obstacles, boxOf(viewport));
    for (const label of labels) {
        label.pin.dataset.labelSide = sides.get(label.id) ?? 'hidden';
    }
}
