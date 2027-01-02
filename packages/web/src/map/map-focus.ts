import type {
    CustomMapPin,
    MapLandmark,
    MapLayer,
    MapTrail,
    SpotlightTarget,
} from '@mabelguide/sdk';
import { effectiveLandmarkKind, guardNotNull, selectMapLayer } from '@mabelguide/sdk';
import type { NavMap } from '../nav/navMap.js';

/*
 * What the map centres on or highlights for a spotlight (a pin shown from another screen) or an
 * AI trail: pure lookups over the map's floors.
 */

type Waypoint = MapTrail['waypoints'][number];

/** A spotlight as this screen holds it: one it lit itself knows its pin's floor, for a place may
 * have several pins of one id (ITEMS-105). The other screens are sent the id alone. */
export type PinSpotlight = SpotlightTarget & { layerId?: string };

/** Whether what names a floor, or none, means this one. */
const meansFloor = (at: { layerId?: string | undefined }, floorId: string): boolean =>
    at.layerId === undefined || at.layerId === floorId;

export interface FocusPoint {
    world: [number, number, number];
    layer: MapLayer;
    /** nothing says which floor it is on: `layer` is only the one shown, never to be picked */
    floorUnknown?: true;
}

const isCalibration = (lm: MapLandmark) => effectiveLandmarkKind(lm) === 'calibration';

const isTarget = (lm: MapLandmark, target: SpotlightTarget) =>
    Boolean(
        (target.landmarkId && lm.id === target.landmarkId) ||
        (target.objectiveId && lm.requiresObjective === target.objectiveId),
    );

/**
 * The pin a spotlight points at, searching the shown floor first; null when it isn't on this map.
 * One that names its floor is looked for there alone. A note is on the floor `noteLayer` gives it.
 */
export function spotlightFocus(
    target: PinSpotlight,
    activeLayer: MapLayer,
    layers: readonly MapLayer[],
    {
        customPins,
        held = () => false,
    }: {
        customPins: readonly CustomMapPin[];
        /** a pin the map leaves out is none to centre on (a goal pin NEXT does not name, MAP-441) */
        held?: (lm: MapLandmark) => boolean;
    },
): FocusPoint | null {
    const matches = (lm: MapLandmark) => !isCalibration(lm) && !held(lm) && isTarget(lm, target);
    for (const layer of [activeLayer, ...layers].filter(l => meansFloor(target, l.id))) {
        const pin = layer.landmarks.find(matches);
        if (pin) return { world: pin.world, layer };
    }
    const note = customPins.find(cp => target.landmarkId === cp.id);
    return note ? { world: note.world, layer: noteLayer(note, layers) } : null;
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
    return findWaypointLayer(wp, layers, nav) ?? fallback;
}

/** `waypointLayer` where something says so: the floor named, or the loaded walk data's. */
function findWaypointLayer(
    wp: Waypoint,
    layers: readonly MapLayer[],
    nav: Pick<NavMap, 'layerAt'> | null,
): MapLayer | undefined {
    const named = wp.layerId ? layers.find(l => l.id === wp.layerId) : undefined;
    if (named) return named;
    const walkable = nav?.layerAt(wp.world);
    return walkable ? layers.find(l => l.id === walkable) : undefined;
}

/** A waypoint to centre on: on its own floor, else on the one shown. */
export function waypointFocus(
    wp: Waypoint,
    layers: readonly MapLayer[],
    shown: MapLayer,
    nav: Pick<NavMap, 'layerAt'> | null,
): FocusPoint {
    const layer = findWaypointLayer(wp, layers, nav);
    return layer
        ? { world: wp.world, layer }
        : { world: wp.world, layer: shown, floorUnknown: true };
}

/**
 * The floor a player's note is on: the one it was saved on while the map still has it; else the
 * floor `selectMapLayer`, the rule that places the player, gives its saved `world` (by height, then
 * by priority), so it is never nowhere (MAP-250, MAP-251). The Map's pins, going to a note, wayfinding
 * and the AI's prompt all place it by this (MAP-252); the note itself is never changed, so an
 * older plugin still finds it (MAP-253).
 */
export function noteLayer(
    note: Pick<CustomMapPin, 'layerId' | 'world'>,
    layers: readonly MapLayer[],
): MapLayer {
    const saved = layers.find(l => l.id === note.layerId);
    if (saved) return saved;
    const [x, y, z] = note.world;
    /* the rule reads only the floors; no hysteresis with no previous floor */
    const { layerId } = selectMapLayer(
        { viewBox: [1, 1], hysteresisMs: 0, layers: [...layers] },
        { x, y, z, headingDeg: 0 },
        null,
        0,
    );
    const chosen = layers.find(l => l.id === layerId);
    guardNotNull(chosen, 'the floor chosen for a note is not on the map');
    return chosen;
}

/** The pin on the shown floor that the trail ends at, or null. */
export function destinationLandmark(trail: MapTrail | null, layer: MapLayer): MapLandmark | null {
    const id = trailDestination(trail)?.landmarkId;
    return id ? (layer.landmarks.find(l => l.id === id) ?? null) : null;
}

/** Whether a pin of a floor is the spotlight's target or a stop on the route being followed. Where
 * they name another floor, this one's pin of the same id is a copy of it (a dungeon floor drawn as
 * several sheets), lit too unless its pack hides it: then it is not the one meant (ITEMS-105). */
export function isSpotlit(
    lm: MapLandmark,
    floorId: string,
    {
        target,
        trail,
        isHidden,
    }: {
        target: PinSpotlight | null;
        trail: MapTrail | null;
        isHidden: (lm: MapLandmark) => boolean;
    },
): boolean {
    const means = (at: { layerId?: string | undefined }) =>
        meansFloor(at, floorId) || !isHidden(lm);
    if (target && isTarget(lm, target) && means(target)) return true;
    if (!trail || trail.nudgeOnly) return false;
    return trail.waypoints.some(w => w.landmarkId === lm.id && means(w));
}
