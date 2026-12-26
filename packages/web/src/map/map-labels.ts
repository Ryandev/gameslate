/*
 * Label collisions: where each place name (MAP-31) and each shown pin label goes so it covers no
 * other label, no pin, no group bubble and, where it can, not the player. Pure: boxes are screen pixels,
 * measured by the caller.
 */

import { guard } from '@gameslate/sdk';

export interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
}

export type LabelSide = 'right' | 'left' | 'below' | 'above' | 'hidden';

export interface PinLabel {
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
export function placeLabels<T extends PinLabel>(
    labels: readonly T[],
    obstacles: readonly Box[],
    bounds: Box,
): Array<{ label: T; side: LabelSide }> {
    const placed: Box[] = [];
    return labels.map(label => {
        const side = SIDES.find(s => {
            const box = labelBox(label.anchor, label, s);
            return (
                inside(box, bounds) &&
                !placed.some(p => overlaps(box, p)) &&
                !obstacles.some(o => overlaps(box, o))
            );
        });
        if (!side) return { label, side: 'hidden' };
        placed.push(labelBox(label.anchor, label, side));
        return { label, side };
    });
}

/* A place name's gap from its point when it steps aside: clear of a pin token (28 px) on it. */
const NAME_GAP_PX = 15;
/* between two lines of names stacked above or below a point */
const NAME_LINE_GAP_PX = 2;

/** Where a name's centre sits from its point, in screen pixels; `hidden` when nothing is free. */
export type NameSpot = { dx: number; dy: number } | 'hidden';

export interface PlaceNameLabel {
    /** the point the name is for, on screen */
    at: { x: number; y: number };
    width: number;
    height: number;
}

/**
 * The spots a name of this size tries, nearest first: on its point; a step above, below, left,
 * right; the four corners; then a second line above and below. Near enough to read as the place's
 * name, far enough to clear a pin on the point.
 */
export function nameSpots(size: {
    width: number;
    height: number;
}): Array<{ dx: number; dy: number }> {
    const dy = NAME_GAP_PX + size.height / 2;
    const dx = NAME_GAP_PX + size.width / 2;
    const dy2 = dy + size.height + NAME_LINE_GAP_PX;
    return [
        { dx: 0, dy: 0 },
        { dx: 0, dy: -dy },
        { dx: 0, dy },
        { dx: -dx, dy: 0 },
        { dx, dy: 0 },
        { dx: -dx, dy: -dy },
        { dx, dy: -dy },
        { dx: -dx, dy },
        { dx, dy },
        { dx: 0, dy: -dy2 },
        { dx: 0, dy: dy2 },
    ];
}

/** The box a name of this size takes with its centre at `spot` from its point. */
export function nameBox(
    at: { x: number; y: number },
    size: { width: number; height: number },
    spot: { dx: number; dy: number },
): Box {
    return {
        width: size.width,
        height: size.height,
        left: at.x + spot.dx - size.width / 2,
        top: at.y + spot.dy - size.height / 2,
    };
}

/**
 * Greedy, first name first: each takes the nearest spot (`nameSpots`) inside `bounds` clear of the
 * names already placed and every obstacle (pin markers, group bubbles), and clear of the `soft`
 * ones too (the player) where any spot is; with none free it fades out until a zoom makes room
 * (MAP-31). Never merged: a name is one name.
 */
export function placeNames<T extends PlaceNameLabel>(
    names: readonly T[],
    obstacles: readonly Box[],
    bounds: Box,
    soft: readonly Box[] = [],
): Array<{ name: T; spot: NameSpot; box: Box | null }> {
    const placed: Box[] = [];
    const free = (box: Box, avoid: readonly Box[]) =>
        inside(box, bounds) && !avoid.some(o => overlaps(box, o));
    return names.map(name => {
        const spots = nameSpots(name).map(spot => ({ spot, box: nameBox(name.at, name, spot) }));
        const hard = [...placed, ...obstacles];
        const found =
            spots.find(s => free(s.box, [...hard, ...soft])) ?? spots.find(s => free(s.box, hard));
        if (!found) return { name, spot: 'hidden', box: null };
        placed.push(found.box);
        return { name, ...found };
    });
}

const boxOf = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
};

const isShown = (el: Element) => el.getClientRects().length > 0;

/**
 * Who places a label first: a spotlit pin, then a boss not yet beaten or live on the Map now
 * (MAP-365, MAP-374), then the rest.
 */
export function labelPriority(pin: HTMLElement): number {
    if (pin.classList.contains('is-spotlight')) return 0;
    if (pin.classList.contains('is-live-boss')) return 1;
    return pin.classList.contains('role-boss') && !pin.classList.contains('is-done') ? 1 : 2;
}

/** What every label keeps clear of: pin markers and group bubbles. */
function markerBoxes(pins: readonly HTMLElement[], viewport: HTMLElement): Box[] {
    const markers = pins.flatMap(pin => (pin.firstElementChild ? [pin.firstElementChild] : []));
    const partnerMarks = viewport.querySelectorAll('.partner-mark');
    return [...markers, ...partnerMarks, ...viewport.querySelectorAll('.map-cluster')]
        .filter(isShown)
        .map(boxOf);
}

/* The player as drawn: pin labels keep clear of it, and place names where they can (they lie
 * under it, MAP-31). */
function playerBoxes(viewport: HTMLElement): Box[] {
    const player = viewport.querySelector<HTMLElement>('.player-pin');
    return player && player.style.opacity !== '0' && isShown(player) ? [boxOf(player)] : [];
}

/* Places the names (`.map-place-name`, a point holding its text) in the order drawn: each one's
 * offset in `--name-dx` and `--name-dy`, which the CSS moves its text by, and `data-spot`
 * `hidden` when it has none. Returns the boxes they took. */
function arrangePlaceNames(
    viewport: HTMLElement,
    obstacles: readonly Box[],
    player: readonly Box[],
): Box[] {
    const names = [...viewport.querySelectorAll<HTMLElement>('.map-place-name')].flatMap(el => {
        const text = el.firstElementChild;
        /* MapPlaceNames always draws its text: a name without one is broken markup */
        guard(text, 'a place name without its text');
        const point = boxOf(el);
        const { width, height } = boxOf(text);
        return [{ at: { x: point.left, y: point.top }, width, height, el }];
    });
    const placed = placeNames(names, obstacles, boxOf(viewport), player);
    for (const { name, spot } of placed) {
        name.el.dataset.spot = spot === 'hidden' ? 'hidden' : 'shown';
        if (spot === 'hidden') continue;
        name.el.style.setProperty('--name-dx', `${spot.dx.toFixed(1)}px`);
        name.el.style.setProperty('--name-dy', `${spot.dy.toFixed(1)}px`);
    }
    return placed.flatMap(p => (p.box ? [p.box] : []));
}

/* Floor tags (MAP-353): each hangs its label off its dot like a pin's name, first among the pin
 * labels so they make room for it. With no side free it takes the first that stays on the map, on top of what
 * is there: a way is never left unmarked. Returns the boxes the dots and labels took. */
function arrangeFloorTags(viewport: HTMLElement, obstacles: readonly Box[]): Box[] {
    const tags = [...viewport.querySelectorAll<HTMLElement>('.map-floor-anchor')].flatMap(el => {
        const label = el.querySelector('.map-floor-label');
        if (!label || !isShown(label)) return [];
        const { width, height } = boxOf(label);
        return [{ anchor: boxOf(el), width, height, el }];
    });
    const bounds = boxOf(viewport);
    const taken = tags.map(t => t.anchor);
    for (const { label, side } of placeLabels(tags, obstacles, bounds)) {
        /* none free: the first side that stays on the map, else the right */
        const shown =
            side === 'hidden'
                ? (SIDES.find(s => inside(labelBox(label.anchor, label, s), bounds)) ?? 'right')
                : side;
        label.el.dataset.labelSide = shown;
        taken.push(labelBox(label.anchor, label, shown));
    }
    return taken;
}

/**
 * Runs `placeNames` over the place names drawn in `viewport`, then `placeLabels` over its pins,
 * the names placed counting as obstacles, and marks each pin's side (`data-label-side`, which the
 * CSS follows). Measures before it writes: a spot or side only moves an absolutely placed text,
 * so no write changes what was measured.
 */
export function arrangeMapLabels(viewport: HTMLElement): void {
    const pins = [...viewport.querySelectorAll<HTMLElement>('.map-landmark')];
    const markers = markerBoxes(pins, viewport);
    const player = playerBoxes(viewport);
    const names = arrangePlaceNames(viewport, markers, player);
    /* partner tags (COOP-07) choose first, after the floor tags: each is the legend of a mark the player must tell apart */
    const partners = [...viewport.querySelectorAll<HTMLElement>('.partner-pin')].flatMap(pin => {
        const mark = pin.querySelector('.partner-mark');
        const tag = pin.querySelector('.partner-tag');
        if (!mark || !tag || !isShown(tag)) return [];
        const { width, height } = boxOf(tag);
        return [{ anchor: boxOf(mark), width, height, pin }];
    });
    /* spotlit pins first, then the rest top-most first (priority pins are drawn last) */
    const ordered = [...pins].reverse().sort((a, b) => labelPriority(a) - labelPriority(b));
    const labels = ordered.flatMap(pin => {
        const tag = pin.querySelector('.landmark-tag');
        if (!tag || !isShown(tag)) return [];
        const { width, height } = boxOf(tag);
        return [{ anchor: boxOf(pin), width, height, pin }];
    });
    const tagBoxes = arrangeFloorTags(viewport, [...markers, ...player, ...names]);
    const obstacles = [...markers, ...player, ...names, ...tagBoxes];
    const bounds = boxOf(viewport);
    const first = placeLabels([...partners, ...labels], obstacles, bounds);
    for (const { label, side } of first) {
        label.pin.dataset.labelSide = side;
    }
    const taken = first.flatMap(({ label, side }) =>
        side === 'hidden' ? [] : [labelBox(label.anchor, label, side)],
    );
    keepFoughtNames(pins, [...obstacles, ...taken], bounds);
}

/* A boss pin whose boss is live gives its name up (MAP-366), but only to a live boss that got a
 * label: when none of its fighters (`data-fought-by`, the live pins' `data-actor-id`) did, the pin
 * keeps its name (`data-name-kept`, which the CSS shows), placed after the rest. */
function keepFoughtNames(
    pins: readonly HTMLElement[],
    obstacles: readonly Box[],
    bounds: Box,
): void {
    const named = new Set(
        pins.flatMap(pin =>
            pin.classList.contains('is-live-boss') && pin.dataset.labelSide !== 'hidden'
                ? [pin.dataset.actorId]
                : [],
        ),
    );
    const kept = pins.filter(pin => {
        delete pin.dataset.nameKept;
        const by = pin.dataset.foughtBy;
        if (by === undefined) return false;
        return !by.split(' ').some(id => named.has(id));
    });
    for (const pin of kept) pin.dataset.nameKept = '';
    const labels = kept.flatMap(pin => {
        const tag = pin.querySelector('.landmark-tag');
        if (!tag || !isShown(tag)) return [];
        const { width, height } = boxOf(tag);
        return [{ anchor: boxOf(pin), width, height, pin }];
    });
    for (const { label, side } of placeLabels(labels, obstacles, bounds)) {
        label.pin.dataset.labelSide = side;
    }
}
