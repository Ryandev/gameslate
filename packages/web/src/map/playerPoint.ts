import { worldToMapPoint, type Position3D } from '@mabelguide/sdk';
import { isSharedFloor } from '../session/sharedLayers.js';
import type { MapPoint } from './zoomPresets.js';
import { findProjectWorldToMap3D, inRoomUnits, type MapView3D } from './map-projection.js';

const FLAT = { yawDeg: 0, pitchDeg: 90 };

/** Where the player is on the floor as drawn; null when they have no spot on it: a shared floor
 * (MAP-509), a room its table lacks, behind the camera of a floor painted from an angle (MAP-549), or past
 * the drawing's edges. */
export function playerPointOn(view: MapView3D, position: Position3D | null): MapPoint | null {
    if (!position || isSharedFloor(view.layer)) return null;
    const world = inRoomUnits(position);
    /* the floor's edges are those of the floor laid flat, however it is turned on the page; a painted one is
     * asked where they really are, as its projection keeps whoever is past its edge just inside */
    const flat = view.layer.camera
        ? worldToMapPoint(view.layer, position)
        : findProjectWorldToMap3D({ ...view, angles: FLAT }, world);
    const isOn = flat && flat.u >= 0 && flat.v >= 0 && flat.u <= view.vbW && flat.v <= view.vbH;
    const at = isOn && findProjectWorldToMap3D(view, world);
    return at ? { u: at.u, v: at.v } : null;
}
