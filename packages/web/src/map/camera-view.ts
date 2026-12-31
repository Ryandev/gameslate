import { worldToMapPoint, type MapLayer } from '@mabelguide/sdk';
import type { WorldSpot } from './map-projection.js';

/* A floor painted from an angle (MAP-544, #829): placed by its own camera, never tilted or turned. */

/* A place past the floor's edge is kept this share of the floor's width inside it, on both axes
 * (a unit is as long across as down). A pin is 22 px wide and the Map is 320 px across on the
 * narrowest phone, so half a pin is 11 / 320 = 3.5%. The pin's real size isn't known here, so
 * this is the share for the biggest pin on the narrowest phone; a floor fitted by its height
 * has a narrower picture and keeps a little less than half a pin. */
const EDGE_INSET_SHARE = 0.035;

export interface CameraProjection {
    u: number;
    v: number;
    floorU: number;
    floorV: number;
    screenHeadingDeg: number;
    /** behind the camera: u and v are NaN and nothing is drawn (MAP-549) */
    behindCamera?: true;
}

const inside = (n: number, of: number, edge: number) => Math.max(edge, Math.min(of - edge, n));

/** Where a world point is on the floor's own picture, kept just inside the floor's own viewBox. */
export function projectOnCameraFloor(
    layer: MapLayer,
    vb: { vbW: number; vbH: number },
    world: WorldSpot,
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
    const edge = vb.vbW * EDGE_INSET_SHARE;
    const u = inside(p.u, vb.vbW, edge);
    const v = inside(p.v, vb.vbH, edge);
    return { u, v, floorU: u, floorV: v, screenHeadingDeg: p.screenHeadingDeg };
}
