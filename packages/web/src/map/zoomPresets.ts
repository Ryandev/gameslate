import type { MapLayer } from '@mabelguide/sdk';
import { MAX_ZOOM, MIN_ZOOM } from '../hooks/mapZoomGestures.js';
import { cellShapes, shapesBounds, type Bounds } from './MapCellMarks.js';
import type { ParsedVectorFloorplan } from './floorplan.js';

/* The zooms the Map's button steps through (MAP-43), the same on every map of every game. */
export const ZOOM_LEVELS = [MIN_ZOOM, 2, 3, 5, MAX_ZOOM] as const;
/** What Follow zooms to on a floor that opens whole. */
export const FOLLOW_ZOOM = 2;
/** With the whole floor shown, a room narrower than this in CSS px can't be read: it opens closer. */
export const ROOM_READS_AT_PX = 40;
/** A zoom made by hand this near a level is at it: a tap that moved by less would seem to do nothing. */
const AT_LEVEL = 1.1;

export interface MapPoint {
    u: number;
    v: number;
}

/** The level a zoom is at, counted from 0: the closest one it is as close as. */
export const levelAt = (zoom: number): number =>
    Math.max(0, ZOOM_LEVELS.filter(level => zoom * AT_LEVEL > level).length - 1);

/** The zoom a tap goes to from this one: the next level closer, or after the last the whole. */
export const nextLevel = (zoom: number): number =>
    ZOOM_LEVELS.find(level => level > zoom * AT_LEVEL) ?? MIN_ZOOM;

/** The zoom a floor opens at (MAP-633): the first level where an ordinary room, `roomPx` wide with the
 * whole floor shown, can be read, or the last; whole where no room is named. */
export function openingZoom(roomPx: number | null): number {
    if (roomPx === null) return MIN_ZOOM;
    return ZOOM_LEVELS.find(level => roomPx * level >= ROOM_READS_AT_PX) ?? MAX_ZOOM;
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
