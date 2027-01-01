import type { MapLayer } from '../registry-schema.js';
import type { Position3D } from '../types-schema.js';
import {
    findCameraGroundPoint,
    findCameraHeadingDeg,
    findCameraPoint,
} from './camera-projection.js';

/* What `worldToMapPoint` and `mapPointToWorld` do on a floor with a `camera` (MAP-544 to 546). */

/** The facing in the game's units, on the top-down affine (what a floor without a camera draws). */
export const facingDegOf = (layer: MapLayer, headingDeg: number): number =>
    layer.headingSign * headingDeg + layer.headingOffsetDeg;

/** A world point on a camera floor; a point behind the camera has no u, v (NaN) and says so. */
export function projectOnCamera(
    layer: MapLayer,
    camera: NonNullable<MapLayer['camera']>,
    pos: Pick<Position3D, 'x' | 'y' | 'z'> & { headingDeg: number },
): { u: number; v: number; screenHeadingDeg: number; behindCamera?: true } {
    const p = findCameraPoint(camera, pos.x, pos.y, pos.z);
    const heading = findCameraHeadingDeg(layer, camera, pos, facingDegOf(layer, pos.headingDeg));
    if (!p || heading === undefined) {
        return { u: Number.NaN, v: Number.NaN, screenHeadingDeg: Number.NaN, behindCamera: true };
    }
    return { u: p.u, v: p.v, screenHeadingDeg: heading };
}

/** The pixel's spot on the plane `y = planeY` as [x, y, z], or none where it isn't in front. */
export function findWorldOnCamera(
    camera: NonNullable<MapLayer['camera']>,
    u: number,
    v: number,
    planeY: number,
): [number, number, number] | undefined {
    const hit = findCameraGroundPoint(camera, u, v, planeY);
    return hit ? [hit.x, planeY, hit.z] : undefined;
}
