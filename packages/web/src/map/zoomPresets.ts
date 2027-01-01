import type { MapLayer } from '@mabelguide/sdk';
import { MIN_ZOOM } from '../hooks/mapZoomGestures.js';
import { cellShapes, shapesBounds, type Bounds } from './MapCellMarks.js';
import type { ParsedVectorFloorplan } from './floorplan.js';

/* The zooms the Map's button steps through (MAP-43), the same on every map of every game. */
export const ZOOM_LEVELS = [MIN_ZOOM, 2, 3, 5, 8] as const;
/** What Follow zooms to on a floor that opens whole. */
export const FOLLOW_ZOOM = 2;
/** With the whole floor shown, a room narrower than this in CSS px can't be read: it opens closer. */
export const ROOM_READS_AT_PX = 40;
/** How large a floor may be drawn, in CSS px, past the zoom any page allows (MAP-634). */
export const MAX_DRAWN_PX = 9000;
const ALWAYS_ALLOWED = 6;
/** A zoom made by hand this near a level is at it: a tap that moved by less would seem to do nothing. */
const AT_LEVEL = 1.1;

export interface MapPoint {
    u: number;
    v: number;
}

/** The levels on a page where the whole floor is `drawnPx` long: on a large one the last stops short. */
export function zoomLevels(drawnPx: number): readonly number[] {
    const closest = Math.max(ALWAYS_ALLOWED, MAX_DRAWN_PX / drawnPx);
    return ZOOM_LEVELS.map(level => Math.min(level, closest));
}

/** The level a zoom is at, counted from 0: the closest one it is as close as. */
export const levelAt = (levels: readonly number[], zoom: number): number =>
    Math.max(0, levels.filter(level => zoom * AT_LEVEL > level).length - 1);

/** Where a tap goes from this zoom, counted from 0: the next level closer, or after the last the whole. */
export const nextLevel = (levels: readonly number[], zoom: number): number =>
    Math.max(
        0,
        levels.findIndex(level => level > zoom * AT_LEVEL),
    );

/** The zoom a floor opens at (MAP-633): the first level where an ordinary room, `roomPx` wide with the
 * whole floor shown, can be read, or the last; whole where no room is named. */
export function openingZoom(levels: readonly number[], roomPx: number | null): number {
    if (roomPx === null) return MIN_ZOOM;
    return levels.find(level => roomPx * level >= ROOM_READS_AT_PX) ?? levels.at(-1) ?? MIN_ZOOM;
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
