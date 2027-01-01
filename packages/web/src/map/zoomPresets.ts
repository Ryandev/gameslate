import type { MapLayer } from '@mabelguide/sdk';
import { MAX_ZOOM, MIN_ZOOM } from '../hooks/mapZoomGestures.js';
import { cellShapes, shapesBounds, type Bounds } from './MapCellMarks.js';
import type { ParsedVectorFloorplan } from './floorplan.js';

/*
 * The zooms the Map's zoom button steps through (MAP-43), and the one a floor opens at (MAP-633). They
 * are sized by the floor's ordinary room, so a step shows as much on a small floor as on one of fifty
 * rooms. A floor whose drawing names no rooms has steps of the whole drawing.
 */

/** With the whole floor shown, a room narrower than this in CSS px can't be read: it opens closer. */
export const ROOM_READS_AT_PX = 40;
const ROUNDING_PX = 0.01;
/** The Room step: an ordinary room this wide, or five of them across the page where that is less, but
 * never one too small to read. */
export const ROOM_STEP_PX = 96;
export const ROOM_STEP_ACROSS = 5;
/** The Close step: an ordinary room takes this much of the page's shorter side. */
export const CLOSE_STEP_SHARE = 0.4;
/** The steps where no rooms are named: Follow's own zoom, and twice as close. */
export const FOLLOW_ZOOM = 2.15;
export const CLOSE_ZOOM = 4.3;
/** Two steps nearer each other than this would look alike: the further out of them goes. */
export const STEPS_APART = 1.5;
/** How large a floor may be drawn, in CSS px: about what MAX_ZOOM comes to on a large tablet, and
 * less than on a TV (MAP-634). */
export const MAX_DRAWN_PX = 9000;
/** A zoom made by hand this near a step is at it: a tap that moved by less would seem to do nothing. */
const AT_STEP = 1.1;

export interface MapPoint {
    u: number;
    v: number;
}

/** The page the Map is on, whatever lies over it, and how large its whole drawing is drawn there. */
export interface PageRoom {
    /** the shorter side of the page, less a little room at its edges, in CSS px */
    shortPx: number;
    /** CSS px to one viewBox unit with the whole floor shown */
    pxPerUnit: number;
    /** the longer side of the whole floor as drawn, in CSS px */
    drawnPx: number;
}

const widthOf = (b: Bounds): number => b.maxU - b.minU;
const heightOf = (b: Bounds): number => b.maxV - b.minV;

/**
 * The shorter side of the floor's ordinary room (the middle one of them all), in its viewBox units.
 * Its rooms are the cells its game says are explored or secret: any other is a wall or a mark. Null
 * where the drawing has none.
 */
export function ordinaryRoom(
    plan: ParsedVectorFloorplan | null,
    layer: Pick<MapLayer, 'exploredWhen' | 'secretWhen'>,
): number | null {
    if (!plan || !layer.exploredWhen) return null;
    const names = new Set([
        ...Object.keys(layer.exploredWhen),
        ...Object.keys(layer.secretWhen ?? {}),
    ]);
    const sides = [...cellShapes(plan, names).values()]
        .flatMap(shapes => shapesBounds(shapes) ?? [])
        .map(box => Math.min(widthOf(box), heightOf(box)))
        .filter(side => side > 0)
        .sort((a, b) => a - b);
    return sides[Math.floor(sides.length / 2)] ?? null;
}

const furthest = (page: PageRoom): number => Math.max(MAX_ZOOM, MAX_DRAWN_PX / page.drawnPx);

/** The zoom that shows an ordinary room and its neighbours. */
function roomStep(ordinary: number, page: PageRoom): number {
    const fifth = Math.max(ROOM_READS_AT_PX, page.shortPx / ROOM_STEP_ACROSS);
    const px = Math.min(ROOM_STEP_PX, fifth);
    return Math.min(furthest(page), px / (ordinary * page.pxPerUnit));
}

/** The zoom a floor opens at with the player on it (MAP-633), one of its steps; null: whole. */
export function openingZoom(ordinary: number | null, page: PageRoom): number | null {
    if (ordinary === null || ordinary * page.pxPerUnit >= ROOM_READS_AT_PX) return null;
    const zoom = roomStep(ordinary, page);
    /* so large a drawing that it may not go close enough to read a room (MAP-634) */
    const unread = zoom * ordinary * page.pxPerUnit < ROOM_READS_AT_PX - ROUNDING_PX;
    return unread || zoom < STEPS_APART ? null : zoom;
}

/**
 * The steps, widest first: Whole, Area (between it and Room, on a floor so large that Room is a long
 * way in), Room and Close; no two that look alike.
 */
export function zoomPresets(ordinary: number | null, page: PageRoom): readonly number[] {
    if (ordinary === null) return [MIN_ZOOM, FOLLOW_ZOOM, CLOSE_ZOOM];
    const room = roomStep(ordinary, page);
    const closePx = page.shortPx * CLOSE_STEP_SHARE;
    const close = Math.min(furthest(page), closePx / (ordinary * page.pxPerUnit));
    const steps = [MIN_ZOOM];
    for (const zoom of [Math.sqrt(room), room, close])
        if (zoom >= (steps.at(-1) ?? MIN_ZOOM) * STEPS_APART) steps.push(zoom);
    return steps;
}

/** The step a zoom is at, counted from 0: the closest one it is as close as. */
export const stepAt = (presets: readonly number[], zoom: number): number =>
    Math.max(0, presets.filter(p => zoom * AT_STEP > p).length - 1);

/** Where a tap goes from this zoom: the next step closer, or after the closest the widest. */
export const nextPreset = (presets: readonly number[], zoom: number): number =>
    presets.find(p => p > zoom * AT_STEP) ?? MIN_ZOOM;

/** The closest a floor zooms by hand: at least as close as its closest step (MAP-634). */
export const closestZoom = (presets: readonly number[]): number => Math.max(MAX_ZOOM, ...presets);
