import { MIN_ZOOM } from './mapZoomGestures.js';

/*
 * The room the map has on its stage, where the whole map opens, and how far past it the map may be
 * dragged (MAP-542, MAP-583). The room is between the top bar's buttons and the bottom ones, or, on a
 * short screen whose buttons stand in the corners, the whole height between them.
 */

/** Stage size, how much of it the bars over the map take, and the map's size at zoom 1. */
export interface StageGeometry {
    stW: number;
    stH: number;
    vpW: number;
    vpH: number;
    /** how far down the stage the top bar's buttons and place name reach */
    headH: number;
    /** how far down the whole top bar reaches, the rows that come and go in it too */
    barH: number;
    /** how far up from the stage's foot the bottom buttons reach */
    toolsH: number;
    /** how far up the whole bottom bar reaches, a route's banner or a warning too */
    footH: number;
    /** how wide the strip down the stage's middle is that no button stands in */
    clearW: number;
    /** the room kept above and below the whole map where it opens */
    roomTop: number;
    roomFoot: number;
}

/* a page this much wider or narrower is another page to open a floor on; less is a side panel's edge */
const WIDTH_CHANGED = 0.1;

/** Whether the page was turned, or is another width: a browser's bar or a keyboard takes only height,
 * and is neither, though it can leave an upright page wider than high. */
export function isAnotherPage(
    was: Pick<StageGeometry, 'stW' | 'stH'>,
    now: Pick<StageGeometry, 'stW' | 'stH'>,
): boolean {
    const turned = was.stW > was.stH !== now.stW > now.stH && was.stW !== now.stW;
    return turned || Math.abs(now.stW / was.stW - 1) > WIDTH_CHANGED;
}

/** What is measured, before the map is fitted to it. */
export type MeasuredStage = Omit<StageGeometry, 'vpW' | 'vpH' | 'roomTop' | 'roomFoot'>;

/* The space left around the map, so an edge is never against a button nor the screen's own. */
export const EDGE_PX = 12;

/* The buttons take at most this much of the stage from the map at each end: on a small screen the
 * map keeps half the height, and what is under a tall bar is dragged clear. */
export const MAX_BAR_SHARE = 0.25;

/* How far past that an edge can be dragged, as a share of the stage: a drag always answers, and a
 * place at the map's very edge comes clear of a thumb. */
export const DRAG_PAST_SHARE = 0.15;

/* Zooming out from here to the whole map takes a map dragged past its room back to the middle. */
const SETTLE_ZOOM = 1.3;

/** One direction of the stage: the room at each end, and how far a drag must always reach there. */
interface Axis {
    size: number;
    before: number;
    after: number;
    reachBefore: number;
    reachAfter: number;
}

const barRoom = (barPx: number, stagePx: number): number =>
    EDGE_PX + Math.min(barPx, stagePx * MAX_BAR_SHARE);

const across = (g: Pick<StageGeometry, 'stW'>): Axis => ({
    size: g.stW,
    before: EDGE_PX,
    after: EDGE_PX,
    reachBefore: EDGE_PX,
    reachAfter: EDGE_PX,
});

const down = (g: Omit<StageGeometry, 'vpW' | 'vpH' | 'stW' | 'clearW'>): Axis => ({
    size: g.stH,
    before: g.roomTop,
    after: g.roomFoot,
    reachBefore: EDGE_PX + g.barH,
    reachAfter: EDGE_PX + g.footH,
});

const roomOf = (a: Axis): number => Math.max(1, a.size - a.before - a.after);

/** Where the map starts when it is in the middle of its room. */
const middleOf = (a: Axis, mapPx: number): number => a.before + (roomOf(a) - mapPx) / 2;

/** How far from the middle a map larger than its room goes before an edge comes into the room. */
const spareOf = (a: Axis, mapPx: number): number => Math.max(0, mapPx - roomOf(a)) / 2;

function keepIn(a: Axis, mapPx: number, pan: number): number {
    const middle = middleOf(a, mapPx);
    const furthest = spareOf(a, mapPx) + a.size * DRAG_PAST_SHARE;
    const most = Math.max(middle + furthest, a.reachBefore);
    const least = Math.min(middle - furthest, a.size - a.reachAfter - mapPx);
    return Math.max(least, Math.min(most, pan));
}

function settle(a: Axis, mapPx: number, pan: number, share: number): number {
    const middle = middleOf(a, mapPx);
    const spare = spareOf(a, mapPx);
    const past = Math.abs(pan - middle) - spare;
    return past <= 0 ? pan : middle + Math.sign(pan - middle) * (spare + past * share);
}

export interface Pan {
    panX: number;
    panY: number;
}

/** The whole map's size and the room it opens in, for a drawing of this shape: the larger of the map
 * between the bars, and the map in the buttons' clear strip with the whole height. */
export function fitMap(
    stage: MeasuredStage,
    aspect: number,
): Pick<StageGeometry, 'vpW' | 'vpH' | 'roomTop' | 'roomFoot'> {
    const widthIn = (widest: number, room: { roomTop: number; roomFoot: number }) =>
        Math.min(widest, roomOf(down({ ...stage, ...room })) * aspect);
    const bars = {
        roomTop: barRoom(stage.headH, stage.stH),
        roomFoot: barRoom(stage.toolsH, stage.stH),
    };
    const edges = { roomTop: EDGE_PX, roomFoot: EDGE_PX };
    const betweenBars = widthIn(roomOf(across(stage)), bars);
    const betweenButtons = widthIn(stage.clearW - 2 * EDGE_PX, edges);
    return betweenButtons > betweenBars
        ? { vpW: betweenButtons, vpH: betweenButtons / aspect, ...edges }
        : { vpW: betweenBars, vpH: betweenBars / aspect, ...bars };
}

/** The map in the middle of its room. */
export const middleAt = (geom: StageGeometry, zoom: number): Pan => ({
    panX: middleOf(across(geom), geom.vpW * zoom),
    panY: middleOf(down(geom), geom.vpH * zoom),
});

const STRAIGHT = { across: 1, down: 1 };

/** Keeps the map in reach: every edge comes clear of the bars and a little further, no more. A turned map
 * reaches past its straight box, evenly on both sides, by the share it takes (`turnedShare`). */
export function clampPanTo(
    geom: StageGeometry,
    zoom: number,
    pan: Pan,
    turned: { across: number; down: number } = STRAIGHT,
): Pan {
    const keep = (a: Axis, boxPx: number, share: number, at: number) => {
        const past = (boxPx * (share - 1)) / 2;
        return keepIn(a, boxPx * share, at - past) + past;
    };
    return {
        panX: keep(across(geom), geom.vpW * zoom, turned.across, pan.panX),
        panY: keep(down(geom), geom.vpH * zoom, turned.down, pan.panY),
    };
}

const settling = (zoom: number): number =>
    Math.min(1, (zoom - MIN_ZOOM) / (SETTLE_ZOOM - MIN_ZOOM));

/** A pan on the way out from one zoom to a lower one: what is past the room shrinks evenly to
 * nothing, so the whole map ends in the middle without a jump. */
export function settleOut(geom: StageGeometry, zooms: { from: number; to: number }, pan: Pan): Pan {
    if (zooms.to >= zooms.from) return pan;
    const share = settling(zooms.to) / settling(zooms.from);
    return {
        panX: settle(across(geom), geom.vpW * zooms.to, pan.panX, share),
        panY: settle(down(geom), geom.vpH * zooms.to, pan.panY, share),
    };
}

/* the buttons and the place name; not those of the rows that come and go under them */
const HEAD_CONTROLS =
    '.map-floors-and-place button, .map-floors-and-place select, .panel-tools button, .map-place-caption';
const FOOT_CONTROLS = '.panel-tools button, .map-zoom';
/* measuring copies nobody sees, and the tools a zoomed or turned map brings: a map that changed size
 * as one of those came would jump under the finger */
const NOT_COUNTED = '.floor-measure, .is-ghost, .map-tool-passing';

/** An element's left and right edges on the stage (as laid out: a stage being animated is whole). */
function sidesOn(stage: HTMLElement, el: HTMLElement): [number, number] {
    let left = 0;
    let at: Element | null = el;
    while (at instanceof HTMLElement && at !== stage) {
        left += at.offsetLeft;
        at = at.offsetParent;
    }
    return [left, left + el.offsetWidth];
}

/** How wide the strip down the stage's middle is that no button stands in. */
function clearWidth(stage: HTMLElement, stW: number, controls: readonly HTMLElement[]): number {
    const middle = stW / 2;
    const gaps = controls
        .filter(el => el.offsetWidth > 0 && !el.closest(NOT_COUNTED))
        .map(el => {
            const [left, right] = sidesOn(stage, el);
            return Math.max(0, left - middle, middle - right);
        });
    return 2 * Math.min(middle, ...gaps);
}

/** What the bars over the map take of the stage, measured (nothing where none is laid out). */
export function measureBars(
    stage: HTMLElement,
    { stW, stH }: Pick<StageGeometry, 'stW' | 'stH'>,
): Pick<StageGeometry, 'headH' | 'barH' | 'toolsH' | 'footH' | 'clearW'> {
    const top = stage.querySelector<HTMLElement>('.map-bar-top');
    const fixed = top?.querySelectorAll<HTMLElement>(
        '.map-floors-and-place, .panel-tools, .map-place-row',
    );
    const ends = [...(fixed ?? [])].map(el => el.offsetTop + el.offsetHeight);
    const foot = stage.querySelector<HTMLElement>('.map-bar-bottom');
    const tools = foot?.querySelector<HTMLElement>('.panel-tools');
    const footH = foot && foot.offsetHeight > 0 ? stH - foot.offsetTop : 0;
    return {
        headH: top ? top.offsetTop + Math.max(0, ...ends) : 0,
        barH: top ? top.offsetTop + top.offsetHeight : 0,
        toolsH: footH > 0 && tools ? footH - tools.offsetTop : footH,
        footH,
        clearW: clearWidth(stage, stW, [
            ...(top?.querySelectorAll<HTMLElement>(HEAD_CONTROLS) ?? []),
            ...(foot?.querySelectorAll<HTMLElement>(FOOT_CONTROLS) ?? []),
        ]),
    };
}

const BARS = '.map-bar-top, .map-bar-bottom';

/** Runs `changed` whenever a bar or a button in it changes size, comes or goes; answers with the stop.
 * A longer place name in a bar of the same size is a change of what stands there too. */
export function watchBars(stage: HTMLElement, changed: () => void): () => void {
    if (typeof ResizeObserver === 'undefined') return () => undefined;
    const sizes = new ResizeObserver(changed);
    const watchAll = () => {
        sizes.disconnect();
        sizes.observe(stage);
        const parts = `${BARS}, .map-bar-bottom > *, .panel-tools, .map-place-caption`;
        for (const part of stage.querySelectorAll(parts)) sizes.observe(part);
    };
    watchAll();
    /* a part new here is watched too; its first report re-measures */
    const parts = new MutationObserver(watchAll);
    for (const bar of stage.querySelectorAll(BARS))
        /* deep in the bottom bar only a route's distance changes, several times a second */
        parts.observe(bar, { childList: true, subtree: bar.matches('.map-bar-top') });
    return () => {
        sizes.disconnect();
        parts.disconnect();
    };
}

/** A point of the page, as an event gives it. */
export interface PagePoint {
    clientX: number;
    clientY: number;
}

/** A point of the page on the stage; the stage's centre where none is given. */
export function focalPoint(stage: HTMLElement, at?: PagePoint): { x: number; y: number } {
    const rect = stage.getBoundingClientRect();
    return at
        ? { x: at.clientX - rect.left, y: at.clientY - rect.top }
        : { x: rect.width * 0.5, y: rect.height * 0.5 };
}
