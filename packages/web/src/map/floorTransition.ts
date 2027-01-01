import { guard, layerViewBox, type MapLayer } from '@mabelguide/sdk';

/*
 * How two floors of one place sit against each other, from their drawings' own `affine` (world
 * x, z to the drawing's u, v): the same world point is the same spot on both when they share one
 * frame, and a staircase can be kept under one spot of the screen. Nothing here names a game.
 */

export type FloorTransition =
    /* one frame: the camera needs no change */
    | { kind: 'same' }
    /* the same way up and handed, at another scale or place: the camera is moved and scaled */
    | { kind: 'marry' }
    /* not overlapping, or not related by a turn-free scale: changes as it always did */
    | { kind: 'apart' };

type Affine = MapLayer['affine'];
type Point = { u: number; v: number };
type ViewBox = readonly [number, number];

/* Two numbers this close are the same one (the files hold what a fit wrote out). */
const SAME_TOLERANCE = 1e-6;
/* Linear parts this close to a plain scale of each other are the same way up. */
const SCALE_TOLERANCE = 1e-4;
/* Two floors overlap when this share of the smaller one's world footprint is also the other's. */
const MIN_OVERLAP_SHARE = 0.25;
/* The extent a floor draws, from its landmarks, is padded by this share of the drawing. */
const EXTENT_PADDING_SHARE = 0.1;
/* Below this a drawing has no area, so there is no world to go back to. */
const MIN_DETERMINANT = 1e-12;

const close = (a: number, b: number, tolerance = SAME_TOLERANCE) =>
    Math.abs(a - b) <= tolerance * (1 + Math.abs(a) + Math.abs(b));

const detOf = ([a, b, , c, d]: Affine) => a * d - b * c;

/** Units of the drawing per unit of the world: the side of a world square drawn. */
const scaleOf = (affine: Affine) => Math.sqrt(Math.abs(detOf(affine)));

const invertible = (affine: Affine) => Math.abs(detOf(affine)) > MIN_DETERMINANT;

const sameFrame = (a: Affine, b: Affine) => a.every((n, i) => close(n, b[i] ?? Number.NaN));

/** Where a world point (x, z) is on a floor's drawing. */
export const toDrawing = ([a, b, tx, c, d, ty]: Affine, x: number, z: number): Point => ({
    u: a * x + b * z + tx,
    v: c * x + d * z + ty,
});

function toWorld(affine: Affine, p: Point): { x: number; z: number } {
    const [a, b, tx, c, d, ty] = affine;
    const det = detOf(affine);
    guard(
        Math.abs(det) > MIN_DETERMINANT,
        'a floor drawing with no area has no world to go back to',
    );
    const du = p.u - tx;
    const dv = p.v - ty;
    return { x: (d * du - b * dv) / det, z: (-c * du + a * dv) / det };
}

/** A point of one floor's drawing, at the same world spot on another's. */
function across(from: Affine, to: Affine, p: Point): Point {
    const world = toWorld(from, p);
    return toDrawing(to, world.x, world.z);
}

/** The world box (x, z) a drawing of this size covers. */
function footprint(affine: Affine, vb: ViewBox) {
    const corners = [
        { u: 0, v: 0 },
        { u: vb[0], v: 0 },
        { u: 0, v: vb[1] },
        { u: vb[0], v: vb[1] },
    ].map(p => toWorld(affine, p));
    const xs = corners.map(c => c.x);
    const zs = corners.map(c => c.z);
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
}

function overlaps(a: Affine, b: Affine, vb: ViewBox): boolean {
    const fa = footprint(a, vb);
    const fb = footprint(b, vb);
    const w = Math.min(fa.x1, fb.x1) - Math.max(fa.x0, fb.x0);
    const h = Math.min(fa.z1, fb.z1) - Math.max(fa.z0, fb.z0);
    if (w <= 0 || h <= 0) return false;
    const area = (f: typeof fa) => (f.x1 - f.x0) * (f.z1 - f.z0);
    return (w * h) / Math.min(area(fa), area(fb)) >= MIN_OVERLAP_SHARE;
}

/* The linear parts differ only by a positive scale: no turn, no mirror (a mirror's would be minus
 * the scale), no shear. */
function sameWayUp(from: Affine, to: Affine): boolean {
    const k = scaleOf(to) / scaleOf(from);
    return [0, 1, 3, 4].every(i => close((from[i] ?? 0) * k, to[i] ?? 0, SCALE_TOLERANCE));
}

/* Floors one above the other have heights that do not share a stretch (they may touch); separate
 * rooms drawn each in its own frame (a grotto's hole) are all at the ground, or give no height. */
function stacked(a: MapLayer, b: MapLayer): boolean {
    const [ra, rb] = [a.yRange, b.yRange];
    if (!ra || !rb) return false;
    return Math.min(ra[1], rb[1]) <= Math.max(ra[0], rb[0]);
}

/**
 * What changing from one floor to another does to the view (`vb` is the place's viewBox). A floor
 * in one frame with the other is `same`; one at another scale is `marry` only where the two are
 * stacked floors of a building (MAP-334), never two separate rooms that happen to overlap.
 */
export function floorTransition(from: MapLayer, to: MapLayer, vb: ViewBox): FloorTransition {
    /* a floor painted from an angle shares no frame with any other (MAP-547) */
    if (from.camera || to.camera) return { kind: 'apart' };
    if (!invertible(from.affine) || !invertible(to.affine)) return { kind: 'apart' };
    if (sameFrame(from.affine, to.affine)) return { kind: 'same' };
    if (
        !sameWayUp(from.affine, to.affine) ||
        !overlaps(from.affine, to.affine, vb) ||
        !stacked(from, to)
    ) {
        return { kind: 'apart' };
    }
    return { kind: 'marry' };
}

/**
 * `floorTransition` for two floors of a place, each on its own canvas (MAP-500): floors on
 * different canvases share no frame, so they are `apart`.
 */
export function floorTransitionIn(
    place: { viewBox: [number, number] },
    from: MapLayer,
    to: MapLayer,
): FloorTransition {
    const [a, b] = [layerViewBox(place, from), layerViewBox(place, to)];
    if (a[0] !== b[0] || a[1] !== b[1]) return { kind: 'apart' };
    return floorTransition(from, to, a);
}

/**
 * The view that keeps the place at the centre of the screen: its spot on the new drawing, and the
 * zoom that draws a stretch of the world as large as it was.
 */
export function heldView(
    from: MapLayer,
    to: MapLayer,
    view: Point & { zoom: number },
): Point & { zoom: number } {
    return {
        ...across(from.affine, to.affine, view),
        zoom: (view.zoom * scaleOf(from.affine)) / scaleOf(to.affine),
    };
}

const rounded = (n: number) => String(Math.round(n * 1e4) / 1e4);

/**
 * The CSS transform (origin at the top left) that lays the old floor's drawing in the new one's
 * frame, so the same world is under the same spot on both; null in one frame.
 */
export function outgoingTransform(from: MapLayer, to: MapLayer, vb: ViewBox): string | null {
    if (sameFrame(from.affine, to.affine)) return null;
    const origin = across(from.affine, to.affine, { u: 0, v: 0 });
    const right = across(from.affine, to.affine, { u: 1, v: 0 });
    const down = across(from.affine, to.affine, { u: 0, v: 1 });
    const matrix = [
        right.u - origin.u,
        right.v - origin.v,
        down.u - origin.u,
        down.v - origin.v,
        0,
        0,
    ];
    const shift = `translate(${rounded((origin.u / vb[0]) * 100)}%, ${rounded((origin.v / vb[1]) * 100)}%)`;
    return `${shift} matrix(${matrix.map(rounded).join(', ')})`;
}

/**
 * Where the view goes once the new floor is shown, when the place kept is well outside what the
 * floor draws (its landmarks' extent, padded): the middle of that extent. Null while it is on it, or
 * where the floor has no landmarks to say.
 */
export function recentreIfOffFloor(floor: MapLayer, vb: ViewBox, place: Point): Point | null {
    if (floor.landmarks.length === 0) return null;
    const spots = floor.landmarks.map(l => toDrawing(floor.affine, l.world[0], l.world[2]));
    const us = spots.map(s => s.u);
    const vs = spots.map(s => s.v);
    const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
    const padU = vb[0] * EXTENT_PADDING_SHARE;
    const padV = vb[1] * EXTENT_PADDING_SHARE;
    const inside =
        place.u >= u0 - padU &&
        place.u <= u1 + padU &&
        place.v >= v0 - padV &&
        place.v <= v1 + padV;
    return inside ? null : { u: (u0 + u1) / 2, v: (v0 + v1) / 2 };
}
