/*
 * Label collisions: where each place name (MAP-31) and each shown pin label goes so it covers no
 * other label, no pin, no group bubble and, where it can, not the player. Pure: boxes are screen pixels,
 * measured by the caller.
 */

import { guard } from '@gameslate/sdk';
import { labelBox, overlaps, type Box } from './label-box.js';
import { layoutTags } from './floor-tag-layout.js';
import {
    NEXT_BREAK_CLASS,
    NEXT_COLON_CLASS,
    NEXT_FIRST_CLASS,
    NEXT_NAME_CLASS,
    NEXT_PIN_CLASS,
    NEXT_SECOND_CLASS,
    NEXT_WORD_CLASS,
    nextRingBox,
    type NextForm,
} from './next-pin.js';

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

/* a kept boss name's rank: after every live boss's label (1), before the ordinary pins' (2) */
const KEPT_RANK = 1.5;
/* an exit that opens a map: after the bosses, before every other mark (MAP-558) */
const OPENS_MAP_RANK = 1.75;
/** The class of a pin whose tap opens the map it leads to (MAP-518): set by `MapPinButton`. */
export const OPENS_MAP_CLASS = 'opens-map';

/**
 * Who places a label first: a spotlit pin, then a boss not yet beaten or live on the Map now
 * (MAP-365, MAP-374), then a pin not done, then the done ones (MAP-373). `is-done` is the pin's
 * own done flag (`done.done`).
 */
export function labelPriority(pin: HTMLElement): number {
    const done = pin.classList.contains('is-done');
    if (pin.classList.contains(NEXT_PIN_CLASS)) return -1;
    if (pin.classList.contains('is-spotlight')) return 0;
    /* a boss pin let keep its name: after every live boss's label, before the ordinary (MAP-468) */
    if (pin.dataset.nameKept !== undefined) return KEPT_RANK;
    if (pin.classList.contains('is-live-boss')) return 1;
    if (pin.classList.contains('role-boss') && !done) return 1;
    if (pin.classList.contains(OPENS_MAP_CLASS) && !done) return OPENS_MAP_RANK;
    return done ? 3 : 2;
}

/* An enemy that is no boss, not spotlit and not Next: drawn under an exit that opens a map (MAP-559). */
export const isOrdinaryEnemy = (pin: HTMLElement): boolean =>
    pin.classList.contains('kind-enemy') &&
    !['is-live-boss', 'role-boss', 'is-spotlight', NEXT_PIN_CLASS].some(c =>
        pin.classList.contains(c),
    );

/** Each drawn pin's marker; the Next pin's is its ring (MAP-395). */
const pinMarkBoxes = (pins: readonly HTMLElement[]): Box[] =>
    pins.flatMap(pin => {
        const marker = pin.firstElementChild;
        if (!marker || !isShown(marker)) return [];
        return [pin.classList.contains(NEXT_PIN_CLASS) ? nextRingBox(boxOf(pin)) : boxOf(marker)];
    });

/** What every label keeps clear of: pin markers (the Next pin's is its ring, MAP-395) and group bubbles. */
function markerBoxes(pinMarks: readonly Box[], viewport: HTMLElement): Box[] {
    const others = [
        ...viewport.querySelectorAll('.partner-mark'),
        ...viewport.querySelectorAll('.map-cluster'),
        /* a way out's number is on its door's corner, past the door's own box (MAP-516) */
        ...viewport.querySelectorAll('.map-landmark .number-square'),
    ]
        .filter(isShown)
        .map(boxOf);
    return [...pinMarks, ...others];
}

/* The player as drawn: pin labels keep clear of it, and place names where they can (they lie
 * under it, MAP-31). */
function playerBoxes(viewport: HTMLElement): Box[] {
    const player = viewport.querySelector<HTMLElement>('.player-pin');
    return player && player.style.opacity !== '0' && isShown(player) ? [boxOf(player)] : [];
}

/* A form of the Next label: its words, how big a box it takes. */
interface NextFormSize {
    form: NextForm;
    width: number;
    height: number;
}

/* The words a named Next label can take, widest first (MAP-426): "Next: <name>", the name alone (the
 * ring says it is the goal), the name on two lines where it has two words or more, then "Next". A
 * pin drawn "?" has only "Next", its one form. */
function nextForms(pin: HTMLElement, tag: Element): NextFormSize[] {
    const width = (c: string) => {
        const el = pin.querySelector(`.${c}`);
        return el ? boxOf(el).width : undefined;
    };
    const full = boxOf(tag);
    const [word, colon, name] = [NEXT_WORD_CLASS, NEXT_COLON_CLASS, NEXT_NAME_CLASS].map(width);
    if (word === undefined || colon === undefined || name === undefined)
        return [{ form: 'full', width: full.width, height: full.height }];
    const [first, second] = [NEXT_FIRST_CLASS, NEXT_SECOND_CLASS].map(width);
    const nameAlone = { width: full.width - word - colon, height: full.height };
    /* two lines: the wider half and the label's own padding, a line taller */
    const lineHeight = Number.parseFloat(getComputedStyle(tag).lineHeight);
    const nameEl = pin.querySelector(`.${NEXT_NAME_CLASS}`);
    const line = Number.isFinite(lineHeight) ? lineHeight : nameEl ? boxOf(nameEl).height : 0;
    const lines =
        first !== undefined && second !== undefined && pin.querySelector(`.${NEXT_BREAK_CLASS}`)
            ? [
                  {
                      form: 'lines' as const,
                      width: nameAlone.width - name + Math.max(first, second),
                      height: full.height + line,
                  },
              ]
            : [];
    return [
        { form: 'full', width: full.width, height: full.height },
        { form: 'name', ...nameAlone },
        ...lines,
        { form: 'word', width: full.width - colon - name, height: full.height },
    ];
}

/* MAP-389: the label of the pin NEXT names is placed before the place names and every other label,
 * which then keep clear of it. It takes the first of its forms (`nextForms`) that has a side free of
 * every pin, number and the player (the other labels and names are placed after it, so they move);
 * with none free for even "Next" the ring stays and the label goes (`hidden`, MAP-396). Returns the
 * boxes it took. */
function arrangeNextLabels(
    pins: readonly HTMLElement[],
    obstacles: readonly Box[],
    bounds: Box,
): Box[] {
    const taken: Box[] = [];
    for (const pin of pins) {
        const tag = pin.querySelector('.landmark-tag');
        if (!pin.classList.contains(NEXT_PIN_CLASS) || !tag) continue;
        /* measure the whole words, not the form the last pass left */
        delete pin.dataset.nextForm;
        if (!isShown(tag)) continue;
        const anchor = nextRingBox(boxOf(pin));
        const forms = nextForms(pin, tag).map(f => ({ ...f, anchor, pin }));
        const chosen = forms.flatMap(f => {
            const [placed] = placeLabels([f], obstacles, bounds);
            return placed && placed.side !== 'hidden' ? [{ form: f, side: placed.side }] : [];
        })[0];
        pin.dataset.labelSide = chosen?.side ?? 'hidden';
        if (!chosen) continue;
        pin.dataset.nextForm = chosen.form.form;
        taken.push(labelBox(anchor, chosen.form, chosen.side));
    }
    return taken;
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
function arrangeFloorTags(
    viewport: HTMLElement,
    obstacles: readonly Box[],
    pins: readonly Box[],
): Box[] {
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
    const counts = [...viewport.querySelectorAll('.map-cluster')].filter(isShown).map(boxOf);
    const placed = layoutTags(tags, obstacles, boxOf(viewport), { counts, pins });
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
        /* a mark's square may stand off its dot's middle (MAP-541) */
        el.style.setProperty('--tag-tap-x', `${p.tap.left - p.anchor.left}px`);
        el.style.setProperty('--tag-tap-y', `${p.tap.top - p.anchor.top}px`);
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
    /* a name kept on the last run is not this run's to rely on: the first pass has none */
    for (const pin of pins) delete pin.dataset.nameKept;
    /* measure the whole words, not the shorter name the last run left */
    for (const pin of pins) delete pin.dataset.labelForm;
    const pinMarks = pinMarkBoxes(pins);
    const enemyMarks = pinMarkBoxes(pins.filter(isOrdinaryEnemy));
    markBarsUnderExits(viewport, pins);
    const markers = markerBoxes(pinMarks, viewport);
    const player = playerBoxes(viewport);
    const next = arrangeNextLabels(pins, [...markers, ...player], boxOf(viewport));
    const names = arrangePlaceNames(viewport, [...markers, ...next], player);
    /* partner tags (COOP-07) choose first, after the floor tags: each is the legend of a mark the player must tell apart */
    const partners = [...viewport.querySelectorAll<HTMLElement>('.partner-pin')].flatMap(pin => {
        const mark = pin.querySelector('.partner-mark');
        const tag = pin.querySelector('.partner-tag');
        if (!mark || !tag || !isShown(tag)) return [];
        const { width, height } = boxOf(tag);
        return [{ anchor: boxOf(mark), width, height, pin }];
    });
    /* spotlit pins first, then the rest top-most first (priority pins are drawn last) */
    const labelsOf = () =>
        [...pins]
            .reverse()
            .sort((a, b) => labelPriority(a) - labelPriority(b))
            .flatMap(pin => {
                const tag = pin.querySelector('.landmark-tag');
                if (pin.classList.contains(NEXT_PIN_CLASS) || !tag || !isShown(tag)) return [];
                const { width, height } = boxOf(tag);
                return [
                    { anchor: boxOf(pin), width, height, pin, ...exitLook(pin, width, enemyMarks) },
                ];
            });
    const tagBoxes = arrangeFloorTags(
        viewport,
        [...markers, ...player, ...names, ...next],
        pinMarks,
    );
    const obstacles = [...markers, ...player, ...names, ...next, ...tagBoxes];
    const bounds = boxOf(viewport);
    const first = placeLabels([...partners, ...labelsOf()], obstacles, bounds);
    applyPlaced(first);
    const taken = first.flatMap(({ label, side, short }) =>
        side === 'hidden' ? [] : [placedBox(label, side, short)],
    );
    const unplaced = keepFoughtNames(pins, [...obstacles, ...taken], bounds);
    /* every side taken by the ordinary labels: the pin's name now ranks after the live bosses' and
     * before the ordinary ones, and the labels are placed again. Everything ranked ahead of it
     * (spotlit, Next, live bosses, partners) is placed as before, so only the kept pin's side and
     * those of the ordinary labels it took from can change (MAP-468) */
    if (!unplaced) return;
    applyPlaced(placeLabels([...partners, ...labelsOf()], obstacles, bounds));
}

/* A health bar is over the player and the pins (MAP-302), but one that lies over an exit that opens
 * a map goes under that exit (`data-under-exit`, which the CSS lowers; MAP-559). */
function markBarsUnderExits(viewport: HTMLElement, pins: readonly HTMLElement[]): void {
    const gates = pinMarkBoxes(pins.filter(pin => pin.classList.contains(OPENS_MAP_CLASS)));
    for (const bar of viewport.querySelectorAll<HTMLElement>('.enemy-bar-layer')) {
        const under = isShown(bar) && gates.some(g => overlaps(boxOf(bar), g));
        if (under) bar.dataset.underExit = '';
        else delete bar.dataset.underExit;
    }
}

/* Marks each pin's side, and `data-label-form` `short` where its shorter name is the one drawn. */
function applyPlaced(placed: ReadonlyArray<PlacedLabel<{ pin: HTMLElement } & PinLabel>>): void {
    for (const { label, side, short } of placed) {
        label.pin.dataset.labelSide = side;
        if (short) label.pin.dataset.labelForm = 'short';
        else delete label.pin.dataset.labelForm;
    }
}

/* What an exit that opens a map adds to its label (MAP-559, MAP-561): the width without "Exit to "
 * (`.exit-to`), and the ordinary enemies' markers it may lie over. Nothing for any other pin. */
function exitLook(
    pin: HTMLElement,
    width: number,
    enemyMarks: readonly Box[],
): { shortWidth?: number; over?: readonly Box[] } {
    if (!pin.classList.contains(OPENS_MAP_CLASS)) return {};
    const to = pin.querySelector('.exit-to');
    return { over: enemyMarks, ...(to ? { shortWidth: width - boxOf(to).width } : {}) };
}

/* A boss pin whose boss is live gives its name up (MAP-366), but only to a live boss that got a
 * label: when none of its fighters (`data-fought-by`, the live pins' `data-actor-id`) did, the pin
 * keeps its name (`data-name-kept`, which the CSS shows), placed after the rest, and with the boss
 * labels again when that left it no side (MAP-468); true when it did. */
function keepFoughtNames(
    pins: readonly HTMLElement[],
    obstacles: readonly Box[],
    bounds: Box,
): boolean {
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
        /* the Next pin's label was placed first, once (MAP-397): not again here */
        if (by === undefined || pin.classList.contains(NEXT_PIN_CLASS)) return false;
        return !by.split(' ').some(id => named.has(id));
    });
    for (const pin of kept) pin.dataset.nameKept = '';
    const labels = kept.flatMap(pin => {
        const tag = pin.querySelector('.landmark-tag');
        if (!tag || !isShown(tag)) return [];
        const { width, height } = boxOf(tag);
        return [{ anchor: boxOf(pin), width, height, pin }];
    });
    const placed = placeLabels(labels, obstacles, bounds);
    for (const { label, side } of placed) {
        label.pin.dataset.labelSide = side;
    }
    return placed.some(({ side }) => side === 'hidden');
}
