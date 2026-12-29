import { MIN_ZOOM } from './mapZoomGestures.js';

/*
 * The room the map has on its stage: between the top bar's buttons and the bottom ones, where the
 * whole map opens, and how far past that it may be dragged (MAP-542, MAP-583).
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
}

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

const down = (g: Omit<StageGeometry, 'vpW' | 'vpH' | 'stW'>): Axis => ({
    size: g.stH,
    before: barRoom(g.headH, g.stH),
    after: barRoom(g.toolsH, g.stH),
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

/** The whole map's size: as large as its room allows, for a drawing of this shape. */
export function fitMap(
    stage: Omit<StageGeometry, 'vpW' | 'vpH'>,
    aspect: number,
): Pick<StageGeometry, 'vpW' | 'vpH'> {
    const vpW = Math.min(roomOf(across(stage)), roomOf(down(stage)) * aspect);
    return { vpW, vpH: vpW / aspect };
}

/** The map in the middle of its room. */
export const middleAt = (geom: StageGeometry, zoom: number): Pan => ({
    panX: middleOf(across(geom), geom.vpW * zoom),
    panY: middleOf(down(geom), geom.vpH * zoom),
});

/** Keeps the map in reach: every edge comes clear of the bars and a little further, no more. */
export const clampPanTo = (geom: StageGeometry, zoom: number, panX: number, panY: number): Pan => ({
    panX: keepIn(across(geom), geom.vpW * zoom, panX),
    panY: keepIn(down(geom), geom.vpH * zoom, panY),
});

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

/** What the bars over the map take of the stage, measured (nothing where none is laid out). */
export function measureBars(
    stage: HTMLElement,
    stH: number,
): Pick<StageGeometry, 'headH' | 'barH' | 'toolsH' | 'footH'> {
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
    };
}
