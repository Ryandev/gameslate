import { findMapPointToWorld, guard, roomPlaceOn, type MapLayer } from '@mabelguide/sdk';
import { projectOnCameraFloor, type CameraProjection } from './camera-view.js';

/*
 * World <-> map-viewport projection under the 3D camera (yaw + pitch). At yaw 0 / pitch 90 it is the
 * same as the sdk's flat worldToMapPoint; the WebGL vertex shader in mesh-gl.ts mirrors it.
 */

export interface Camera3DAngles {
    /** Clockwise map rotation in degrees (0 = North up) */
    yawDeg: number;
    /** Camera elevation angle in degrees: 90 = pure top-down, 30 = steep 3D cutaway */
    pitchDeg: number;
}

/** A floor layer as drawn: its viewBox size, the camera angles and the height it pivots about. */
export interface MapView3D {
    layer: MapLayer;
    vbW: number;
    vbH: number;
    angles: Camera3DAngles;
    pivotY?: number;
}

/**
 * A point in the game's world. `roomId` is set only for what the game gives in a room's own units
 * (`inRoomUnits`); a pin, a note or a route point leaves it out and is placed by the world.
 */
export interface WorldSpot {
    x: number;
    y: number;
    z: number;
    headingDeg?: number;
    roomId?: number | null;
}

/** A live thing in a room's own units: on a floor with `roomShift` it needs its room (MAP-624). */
export const inRoomUnits = <T extends object>(
    spot: T & { roomId?: number | undefined },
): T & { roomId: number | null } => ({ ...spot, roomId: spot.roomId ?? null });

/**
 * Projects a 3D world point `(x, y, z)` into `[0..vbW] x [0..vbH]` viewport coordinates
 * under `(yawDeg, pitchDeg)`. At `yawDeg = 0, pitchDeg = 90`, this is identical to `worldToMapPoint`.
 */
export function projectWorldToMap3D(view: MapView3D, world: WorldSpot): CameraProjection {
    const { layer, vbW, vbH, angles, pivotY = 0 } = view;
    if (layer.camera) return projectOnCameraFloor(layer, view, world);
    /* MAP-623, MAP-624: the room's own shift, and nothing drawn for a room the floor's table lacks */
    const place = roomPlaceOn(layer, world);
    if (place.kind === 'unplaced') {
        /* `behindCamera` is reused here: it means "not on this picture", which every caller already
         * skips, though no camera is involved on this floor */
        const nan = Number.NaN;
        return {
            u: nan,
            v: nan,
            floorU: nan,
            floorV: nan,
            screenHeadingDeg: nan,
            behindCamera: true,
        };
    }
    const [a, b, tx, c, d, ty] = layer.affine;
    /* the room's shift is in its own units, so it is on the spot before the affine */
    const { x, z } = place.spot;
    const uBase = a * x + b * z + tx;
    const vBase = c * x + d * z + ty;
    const scaleUv = Math.hypot(a, c) || Math.hypot(b, d) || 0.25;

    const pivotU = vbW * 0.5;
    const pivotV = vbH * 0.5;
    const du = uBase - pivotU;
    const dv = vBase - pivotV;

    const yawRad = (angles.yawDeg * Math.PI) / 180;
    const pitchRad = (Math.max(25, Math.min(90, angles.pitchDeg)) * Math.PI) / 180;
    const cy = Math.cos(yawRad);
    const sy = Math.sin(yawRad);
    const sp = Math.sin(pitchRad);
    const cp = Math.cos(pitchRad);

    const rx = du * cy + dv * sy;
    const rz = -du * sy + dv * cy;
    const hUv = (world.y - pivotY) * scaleUv;

    const floorU = pivotU + rx;
    const floorV = pivotV + rz * sp;
    const u = floorU;
    const v = floorV - hUv * cp;

    const baseHeading =
        (((layer.headingSign * (world.headingDeg ?? 0) + layer.headingOffsetDeg - angles.yawDeg) %
            360) +
            360) %
        360;

    return { u, v, floorU, floorV, screenHeadingDeg: baseHeading };
}

/**
 * `projectWorldToMap3D`, or `undefined` for a place behind a camera floor's camera (MAP-549): the
 * one place that is decided. A caller that draws, centres on or measures a place asks this and
 * skips what it doesn't give, so no NaN reaches a style, a line or a distance.
 */
export function findProjectWorldToMap3D(
    view: MapView3D,
    world: WorldSpot,
): CameraProjection | undefined {
    const p = projectWorldToMap3D(view, world);
    return p.behindCamera ? undefined : p;
}

/**
 * Inverse of `projectWorldToMap3D` onto horizontal plane `y = fallbackY` so tapping or
 * long-pressing to drop a note works accurately even while rotated or tilted in 3D.
 * It never undoes a room's `roomShift`: a tap cannot know the room, so it gives the world point
 * the floor's own affine puts there, which is where a pin or note (placed by the world) stands.
 */
export function unprojectMap3DToWorld(
    view: MapView3D,
    uScreen: number,
    vScreen: number,
    fallbackY = 0,
): [number, number, number] {
    const { layer, vbW, vbH, angles, pivotY = 0 } = view;
    guard(!layer.camera, 'a floor with a camera may miss the plane: ask findUnprojectMap3DToWorld');
    const [a, b, tx, c, d, ty] = layer.affine;
    const scaleUv = Math.hypot(a, c) || Math.hypot(b, d) || 0.25;
    const pivotU = vbW * 0.5;
    const pivotV = vbH * 0.5;

    const yawRad = (angles.yawDeg * Math.PI) / 180;
    const pitchRad = (Math.max(25, Math.min(90, angles.pitchDeg)) * Math.PI) / 180;
    const cy = Math.cos(yawRad);
    const sy = Math.sin(yawRad);
    const sp = Math.max(0.25, Math.sin(pitchRad));
    const cp = Math.cos(pitchRad);

    const hUv = (fallbackY - pivotY) * scaleUv;
    const rx = uScreen - pivotU;
    const rz = (vScreen - pivotV + hUv * cp) / sp;

    const du = rx * cy - rz * sy;
    const dv = rx * sy + rz * cy;
    const uBase = pivotU + du;
    const vBase = pivotV + dv;

    const det = a * d - b * c;
    if (Math.abs(det) < 1e-9) {
        return [0, Math.round(fallbackY * 10) / 10, 0];
    }
    const duTx = uBase - tx;
    const dvTy = vBase - ty;
    const x = (d * duTx - b * dvTy) / det;
    const z = (-c * duTx + a * dvTy) / det;
    return [Math.round(x * 10) / 10, Math.round(fallbackY * 10) / 10, Math.round(z * 10) / 10];
}

/**
 * `unprojectMap3DToWorld` for any floor: on one with a `camera`, tilt and rotation are off and a
 * tap that doesn't meet the plane in front of the camera drops nothing (MAP-546, MAP-547).
 */
export function findUnprojectMap3DToWorld(
    view: MapView3D,
    uScreen: number,
    vScreen: number,
    fallbackY = 0,
): [number, number, number] | undefined {
    if (view.layer.camera) return findMapPointToWorld(view.layer, uScreen, vScreen, fallbackY);
    return unprojectMap3DToWorld(view, uScreen, vScreen, fallbackY);
}

/** A map point's offset as a CSS percentage of the map, kept 1% inside its edges. */
export const mapPercent = (n: number, of: number): string =>
    `${Math.max(1, Math.min(99, (n / of) * 100)).toFixed(2)}%`;
