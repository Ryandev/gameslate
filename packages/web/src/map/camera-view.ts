import { worldToMapPoint, type MapLayer } from '@gameslate/sdk';

/* A floor painted from an angle (MAP-544, #829): placed by its own camera, never tilted or turned. */

/** A place past the floor's edge is kept this share of the floor inside it (as `mapPercent` does). */
const EDGE_INSET_SHARE = 0.01;

export interface CameraProjection {
    u: number;
    v: number;
    floorU: number;
    floorV: number;
    screenHeadingDeg: number;
    /** behind the camera: u and v are NaN and nothing is drawn (MAP-549) */
    behindCamera?: true;
}

const inside = (n: number, of: number) => {
    const edge = of * EDGE_INSET_SHARE;
    return Math.max(edge, Math.min(of - edge, n));
};

/** Where a world point is on the floor's own picture, kept just inside the floor's own viewBox. */
export function projectOnCameraFloor(
    layer: MapLayer,
    vb: { vbW: number; vbH: number },
    world: { x: number; y: number; z: number; headingDeg?: number },
): CameraProjection {
    const p = worldToMapPoint(layer, { ...world, headingDeg: world.headingDeg ?? 0 });
    if (p.behindCamera) {
        return {
            u: p.u,
            v: p.v,
            floorU: p.u,
            floorV: p.v,
            screenHeadingDeg: p.screenHeadingDeg,
            behindCamera: true,
        };
    }
    const u = inside(p.u, vb.vbW);
    const v = inside(p.v, vb.vbH);
    return { u, v, floorU: u, floorV: v, screenHeadingDeg: p.screenHeadingDeg };
}
