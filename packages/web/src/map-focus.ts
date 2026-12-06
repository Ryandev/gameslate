import type {
    CustomMapPin,
    MapLandmark,
    MapLayer,
    MapTrail,
    SpotlightTarget,
} from '@gameslate/sdk';
import { effectiveLandmarkKind } from '@gameslate/sdk';

/*
 * What the map centres on or highlights for a spotlight (a pin shown from another screen) or an
 * AI trail: pure lookups over the map's floors.
 */

type Waypoint = MapTrail['waypoints'][number];

export interface FocusPoint {
    world: [number, number, number];
    layer: MapLayer;
}

const isCalibration = (lm: MapLandmark) => effectiveLandmarkKind(lm) === 'calibration';

const isTarget = (lm: MapLandmark, target: SpotlightTarget) =>
    Boolean(
        (target.landmarkId && lm.id === target.landmarkId) ||
        (target.objectiveId && lm.requiresObjective === target.objectiveId),
    );

/** The pin a spotlight points at, searching the shown floor first; null when it isn't on this map. */
export function spotlightFocus(
    target: SpotlightTarget,
    activeLayer: MapLayer,
    layers: readonly MapLayer[],
    customPins: readonly CustomMapPin[],
): FocusPoint | null {
    const matches = (lm: MapLandmark) => !isCalibration(lm) && isTarget(lm, target);
    for (const layer of [activeLayer, ...layers]) {
        const pin = layer.landmarks.find(matches);
        if (pin) return { world: pin.world, layer };
        const note = customPins.find(cp => cp.layerId === layer.id && target.landmarkId === cp.id);
        if (note) return { world: note.world, layer };
    }
    return null;
}

/** The trail's last waypoint (its destination), or null for an empty trail. */
export const trailDestination = (trail: MapTrail | null): Waypoint | null =>
    trail?.waypoints.at(-1) ?? null;

/** The destination of a route being followed (not a nudge highlight), or null. */
export const routeDestination = (trail: MapTrail | null): Waypoint | null =>
    trail && !trail.nudgeOnly ? trailDestination(trail) : null;

/** The floor a waypoint is on; the shown floor when it doesn't say (or names an unknown one). */
export const waypointLayer = (
    wp: Waypoint,
    layers: readonly MapLayer[],
    activeLayer: MapLayer,
): MapLayer => (wp.layerId ? layers.find(l => l.id === wp.layerId) : undefined) ?? activeLayer;

/** The pin on the shown floor that the trail ends at, or null. */
export function destinationLandmark(trail: MapTrail | null, layer: MapLayer): MapLandmark | null {
    const id = trailDestination(trail)?.landmarkId;
    return id ? (layer.landmarks.find(l => l.id === id) ?? null) : null;
}

/** Whether a pin is the spotlight's target or a stop on the route being followed. */
export function isSpotlit(
    lm: MapLandmark,
    target: SpotlightTarget | null,
    trail: MapTrail | null,
): boolean {
    if (target && isTarget(lm, target)) return true;
    return Boolean(trail && !trail.nudgeOnly && trail.waypoints.some(w => w.landmarkId === lm.id));
}
