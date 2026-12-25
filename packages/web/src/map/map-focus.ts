import type {
    CustomMapPin,
    MapLandmark,
    MapLayer,
    MapTrail,
    SpotlightTarget,
} from '@gameslate/sdk';
import { effectiveLandmarkKind, guardNotNull } from '@gameslate/sdk';
import type { NavMap } from '../nav/navMap.js';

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

/**
 * The pin a spotlight points at, searching the shown floor first; null when it isn't on this map.
 * A note is on the floor `noteLayer` gives it.
 */
export function spotlightFocus(
    target: SpotlightTarget,
    activeLayer: MapLayer,
    layers: readonly MapLayer[],
    notes: { pins: readonly CustomMapPin[]; nav: Pick<NavMap, 'layerAt'> | null },
): FocusPoint | null {
    const matches = (lm: MapLandmark) => !isCalibration(lm) && isTarget(lm, target);
    for (const layer of [activeLayer, ...layers]) {
        const pin = layer.landmarks.find(matches);
        if (pin) return { world: pin.world, layer };
    }
    const note = notes.pins.find(cp => target.landmarkId === cp.id);
    return note ? { world: note.world, layer: noteLayer(note, layers, notes.nav) } : null;
}

/** The trail's last waypoint (its destination), or null for an empty trail. */
export const trailDestination = (trail: MapTrail | null): Waypoint | null =>
    trail?.waypoints.at(-1) ?? null;

/** The destination of a route being followed (not a nudge highlight), or null. */
export const routeDestination = (trail: MapTrail | null): Waypoint | null =>
    trail && !trail.nudgeOnly ? trailDestination(trail) : null;

/**
 * The floor a waypoint is on: the one it names, else the one whose walk graph holds it (nearest in
 * height), else `fallback`. The route, the camera and the readout all place a stop by this.
 */
export function waypointLayer(
    wp: Waypoint,
    layers: readonly MapLayer[],
    fallback: MapLayer,
    nav: Pick<NavMap, 'layerAt'> | null = null,
): MapLayer {
    const named = wp.layerId ? layers.find(l => l.id === wp.layerId) : undefined;
    if (named) return named;
    const walkable = nav?.layerAt(wp.world);
    return (walkable ? layers.find(l => l.id === walkable) : undefined) ?? fallback;
}

/**
 * The floor a player's note is on: the one it was saved on while the map still has it; else, by its
 * saved `world`, the floor whose ground is nearest its height there (`waypointLayer`, as for a
 * route's stop); else the map's first floor, never nowhere (MAP-250, MAP-251). The Map's pins,
 * going to a note and wayfinding to one all place it by this (MAP-252); the note itself is never
 * changed, so an older plugin still finds it (MAP-253).
 */
export function noteLayer(
    note: Pick<CustomMapPin, 'layerId' | 'world'>,
    layers: readonly MapLayer[],
    nav: Pick<NavMap, 'layerAt'> | null,
): MapLayer {
    const first = layers[0];
    guardNotNull(first, 'the map has no floors');
    return waypointLayer({ world: note.world, layerId: note.layerId }, layers, first, nav);
}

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
