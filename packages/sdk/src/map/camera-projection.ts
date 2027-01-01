import type { MapLayer } from '../registry-schema.js';

/*
 * A floor painted from an angle carries its picture's own `camera` (MAP-544): a 3x4 matrix, row
 * by row. Pure maths, no I/O: `logic.ts` and the web's projection call it for such a floor.
 */

export type Camera = NonNullable<MapLayer['camera']>;

/** Where the camera puts a world point: the drawing's u, v, and `w`, the depth (> 0 in front). */
export interface CameraPoint {
    u: number;
    v: number;
    w: number;
    pu: number;
    pv: number;
}

/** The camera's place for a world point; `undefined` when it is behind the camera (w <= 0). */
export function findCameraPoint(
    camera: Camera,
    x: number,
    y: number,
    z: number,
): CameraPoint | undefined {
    const [p0, p1, p2, p3, q0, q1, q2, q3, w0, w1, w2, w3] = camera;
    const pu = p0 * x + p1 * y + p2 * z + p3;
    const pv = q0 * x + q1 * y + q2 * z + q3;
    const w = w0 * x + w1 * y + w2 * z + w3;
    if (!(w > 0)) return undefined;
    return { u: pu / w, v: pv / w, w, pu, pv };
}

/**
 * The line through the pixel (u, v) meets the plane `y = planeY` here, in front of the camera;
 * `undefined` where it is parallel to it or meets it behind the camera (MAP-546).
 */
export function findCameraGroundPoint(
    camera: Camera,
    u: number,
    v: number,
    planeY: number,
): { x: number; z: number } | undefined {
    const [p0, p1, p2, p3, q0, q1, q2, q3, w0, w1, w2, w3] = camera;
    /* (P - u W) . [x, planeY, z, 1] = 0 and (Q - v W) . [x, planeY, z, 1] = 0 */
    const [a0, a1, a2, a3] = [p0 - u * w0, p1 - u * w1, p2 - u * w2, p3 - u * w3];
    const [b0, b1, b2, b3] = [q0 - v * w0, q1 - v * w1, q2 - v * w2, q3 - v * w3];
    const ra = -(a1 * planeY + a3);
    const rb = -(b1 * planeY + b3);
    const det = a0 * b2 - a2 * b0;
    if (Math.abs(det) < 1e-12) return undefined;
    const x = (ra * b2 - a2 * rb) / det;
    const z = (a0 * rb - ra * b0) / det;
    return findCameraPoint(camera, x, planeY, z) ? { x, z } : undefined;
}

/**
 * The arrow on the picture for a player at a world point who faces `facingDeg` on the top-down
 * `affine` (clockwise from up): the camera's derivative along that facing, exactly (MAP-545).
 * `undefined` when the point is behind the camera or the affine has no area.
 */
export function findCameraHeadingDeg(
    layer: MapLayer,
    camera: Camera,
    at: { x: number; y: number; z: number },
    facingDeg: number,
): number | undefined {
    const [a, b, , c, d] = layer.affine;
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-12) return undefined;
    const point = findCameraPoint(camera, at.x, at.y, at.z);
    if (!point) return undefined;
    const rad = (facingDeg * Math.PI) / 180;
    const fu = Math.sin(rad);
    const fv = -Math.cos(rad);
    const dx = (d * fu - b * fv) / det;
    const dz = (-c * fu + a * fv) / det;
    const [p0, , p2, , q0, , q2, , w0, , w2] = camera;
    const dw = w0 * dx + w2 * dz;
    const du = (p0 * dx + p2 * dz) * point.w - point.pu * dw;
    const dv = (q0 * dx + q2 * dz) * point.w - point.pv * dw;
    return ((((Math.atan2(du, -dv) * 180) / Math.PI) % 360) + 360) % 360;
}
