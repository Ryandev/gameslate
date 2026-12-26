/*
 * Label collisions: where each place name (MAP-31) and each shown pin label goes so it covers no
 * other label, no pin, no group bubble and, where it can, not the player. Pure: boxes are screen pixels,
 * measured by the caller.
 */

import { guard } from '@gameslate/sdk';
import { labelBox, overlaps, type Box } from './label-box.js';
import { layoutTags } from './floor-tag-layout.js';
import { farNameSpots } from './far-name-spots.js';

export type LabelSide = 'right' | 'left' | 'below' | 'above' | 'hidden';

export interface PinLabel {
    /** the pin the label hangs off */
    anchor: Box;
    width: number;
    height: number;
}

const SIDES = ['right', 'left', 'below', 'above'] as const;

export { labelBox, overlaps, type Box };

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
    /* the obstacles, then each name as it is placed: appended, never rebuilt per name or spot */
    const hard: Box[] = [...obstacles];
    const free = (box: Box, ...avoid: Array<readonly Box[]>) =>
        inside(box, bounds) && !avoid.some(list => list.some(o => overlaps(box, o)));
    type Found = { spot: { dx: number; dy: number }; box: Box };
    const tryNames = (
        name: T,
        spotsOf: (size: { width: number; height: number }) => Array<{ dx: number; dy: number }>,
    ): Found | undefined => {
        const spots = spotsOf(name).map(spot => ({ spot, box: nameBox(name.at, name, spot) }));
        return spots.find(s => free(s.box, hard, soft)) ?? spots.find(s => free(s.box, hard));
    };
    /* MAP-380: every name has its near spots before any takes a far one */
    const found = names.map(name => {
        const near = tryNames(name, nameSpots);
        if (near) hard.push(near.box);
        return near;
    });
    return names.map((name, i) => {
        const spot =
            found[i] ?? tryNames(name, size => farNameSpots(size, NAME_GAP_PX, nameSpots(size)));
        if (!spot) return { name, spot: 'hidden', box: null };
        if (!found[i]) hard.push(spot.box);
        return { name, ...spot };
    });
}

const boxOf = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
};

const isShown = (el: Element) => el.getClientRects().length > 0;

/**
 * Who places a label first: a spotlit pin, then a boss not yet beaten (MAP-365), then a pin not
 * done, then the done ones (MAP-373). `is-done` is the pin's own done flag (`done.done`).
 */
export function labelPriority(pin: HTMLElement): number {
    const done = pin.classList.contains('is-done');
    if (pin.classList.contains('is-spotlight')) return 0;
    if (pin.classList.contains('role-boss') && !done) return 1;
    return done ? 3 : 2;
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

/* Floor tags (MAP-353, MAP-369): each hangs its label off its dot like a pin's name, first among the
 * pin labels so they make room for it, and no tag's tap area lies over another's (`layoutTags`): a
 * tag with no room for its words keeps its dot. Returns the boxes the dots and labels took. */
function arrangeFloorTags(viewport: HTMLElement, obstacles: readonly Box[]): Box[] {
    const anchors = [...viewport.querySelectorAll<HTMLElement>('.map-floor-anchor')];
    /* measure the words, not the dot a tag was left with */
    for (const el of anchors) {
        delete el.dataset.labelSide;
        delete el.dataset.labelForm;
    }
    const tags = anchors.flatMap(el => {
        const label = el.querySelector('.map-floor-label');
        if (!label || !isShown(label)) return [];
        const { width, height } = boxOf(label);
        /* the shorter form drops the "To " (`.map-floor-to`); a tag with none has no shorter form */
        const to = el.querySelector('.map-floor-to');
        const shortWidth = to ? width - boxOf(to).width : undefined;
        return [{ anchor: boxOf(el), width, height, ...(shortWidth ? { shortWidth } : {}), el }];
    });
    const placed = layoutTags(tags, obstacles, boxOf(viewport));
    placed.forEach((p, i) => {
        const el = tags[i]?.el;
        guard(el, 'a placed tag without its element');
        el.dataset.labelSide = p.side;
        el.dataset.labelForm = p.form;
        /* how far the tap area reaches past the label, and a mark's tap square */
        const [l, r] = [
            p.label.left - p.tap.left,
            p.tap.left + p.tap.width - p.label.left - p.label.width,
        ];
        const [t, b] = [
            p.label.top - p.tap.top,
            p.tap.top + p.tap.height - p.label.top - p.label.height,
        ];
        el.style.setProperty('--tag-inset', `-${t}px -${r}px -${b}px -${l}px`);
        el.style.setProperty('--tag-tap', `${p.tap.width}px`);
    });
    return [...tags.map(t => t.anchor), ...placed.map(p => p.label)];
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
    for (const { label, side } of placeLabels(
        [...partners, ...labels],
        obstacles,
        boxOf(viewport),
    )) {
        label.pin.dataset.labelSide = side;
    }
}
