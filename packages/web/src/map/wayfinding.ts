import type {
    GameState,
    MapLandmark,
    MapTrail,
    Position3D,
    SpotlightTarget,
} from '@mabelguide/sdk';
import type { MutableRefObject } from 'react';
import type { PanelId, WaypointAction } from '../settings/appConfig.js';
import type { LocationMap } from '../chat/nudge.js';
import { routeWaypoints } from '../chat/nudge.js';
import { noteLayer } from './map-focus.js';
import { playerWorld } from './room-units.js';
import { HELD_PIN_NAME } from '../spoilers/pinSpoilers.js';
import { routeToast, WAYFIND_WORD, type NextNaming, type PinAt } from './route-words.js';
import type { ClientWsMessage, CustomMapPin } from '@mabelguide/sdk';

export interface WayfindingDeps {
    gameState: GameState | null;
    positionRef: MutableRefObject<Position3D | null>;
    locMap: LocationMap | undefined;
    customPinsForLocation: CustomMapPin[];
    /** what this screen's level calls a pin of the map (SPOILERS-60); undefined: not a pin of it.
     * A pin of the map goes to the other screens as its id alone, a note of the player's with its
     * label (SPOILERS-62). */
    pinName: (pinId: string) => string | undefined;
    /** what this screen's level calls any pin, also one its map lacks; "?" while the game or map
     * is not loaded (SPOILERS-64) */
    landmarkName: (lm: MapLandmark) => string;
    /** the pin Next names here with its step's title, read from this screen's own state; null: none
     * (SPOILERS-66). Never sent to the other screens. */
    next: NextNaming | null;
    send: (payload: ClientWsMessage) => void;
    showSpotlight: (target: SpotlightTarget | null) => void;
    broadcastTrail: (trail: MapTrail | null) => void;
    /** this screen shows the map (switched on, and the game has one) */
    mapShown: boolean;
    activePanel: PanelId;
    setActivePanel: (panel: PanelId) => void;
    connectedClients: number;
    flashToast: (msg: string) => void;
    /** a waypoint set from the nudge card closes the card (the trail stays) */
    closeNudgeCard: () => void;
}

/** A route to one stop: named only for a stop that is no pin of the map (`ownName`, else false),
 * so each screen names a pin of the map as its own level does (SPOILERS-62). */
function wayfindTrail(
    ownName: string | false,
    objectiveId: string | undefined,
    waypoints: MapTrail['waypoints'],
): MapTrail {
    return {
        label: ownName ? `${WAYFIND_WORD}: ${ownName}` : WAYFIND_WORD,
        objectiveId,
        waypoints,
    };
}

/** The spotlight as sent to the other screens: a pin this level holds back goes as its id, with
 * no label (SPOILERS-65). */
function spotlightMessage(
    target: SpotlightTarget | null,
    pinName: WayfindingDeps['pinName'],
): ClientWsMessage {
    if (!target) return { type: 'spotlight', clear: true };
    const held = target.landmarkId !== undefined && pinName(target.landmarkId) === HELD_PIN_NAME;
    return {
        type: 'spotlight',
        objectiveId: target.objectiveId,
        landmarkId: target.landmarkId,
        ...(held ? {} : { label: target.label }),
    };
}

/** A pin of a place, as a route's words ask for it (SPOILERS-75). */
function pinAt(pinId: string | undefined, placeId: string | undefined): PinAt | undefined {
    return pinId === undefined ? undefined : { pinId, placeId };
}

/** What a route to a pin is called, and whether it carries the pin's label with it. */
function routeName(deps: WayfindingDeps, lm: MapLandmark, custom: CustomMapPin | undefined) {
    if (custom) return { name: lm.label, carried: true };
    const onMap = deps.pinName(lm.id);
    const name = onMap ?? deps.landmarkName(lm);
    /* SPOILERS-64: a pin this map lacks carries its label, only where this level names it */
    return { name, carried: onMap === undefined && name !== HELD_PIN_NAME };
}

/** The floor a pin is on: a note of the player's by its own, a pin of the map by where it is: the
 * pin itself (several floors may have one of its id, ITEMS-105), else its id for a copy of it: on
 * the floor it was tapped on, then at its spot. */
function layerOf(
    map: LocationMap,
    lm: MapLandmark,
    { custom, tappedOn }: { custom?: CustomMapPin | undefined; tappedOn?: string | undefined } = {},
) {
    if (custom) return map.layers.length > 0 ? noteLayer(custom, map.layers) : undefined;
    const sameSpot = (x: MapLandmark) => x.world.every((at, axis) => at === lm.world[axis]);
    return (
        map.layers.find(l => l.landmarks.includes(lm)) ??
        map.layers.find(l => l.id === tappedOn && l.landmarks.some(x => x.id === lm.id)) ??
        map.layers.find(l => l.landmarks.some(x => x.id === lm.id && sameSpot(x))) ??
        map.layers.find(l => l.landmarks.some(x => x.id === lm.id))
    );
}

/** A waypoint's place, where it is known. */
const inPlace = (placeId: string | undefined) => (placeId === undefined ? {} : { placeId });

/** Pointing at things on the map: spotlights and waypoint routes, shared with every screen. A
 * route's words follow the place of its pin (SPOILERS-75): `setWaypointFromAction`'s `placeId`,
 * the player's own where not said. */
export function wayfinding(deps: WayfindingDeps) {
    const { mapShown, flashToast } = deps;
    /** Tells the player where to look: the Map here if this screen has one, else another screen. */
    const revealOnMap = (doneMsg: string) => {
        if (mapShown) {
            deps.setActivePanel('map');
            flashToast(doneMsg);
        } else if (deps.connectedClients > 1) {
            flashToast('Marked on Map screen');
        }
    };

    const sendSpotlight = (target: SpotlightTarget | null, switchToMapIfEnabled = false) => {
        deps.send(spotlightMessage(target, deps.pinName));
        deps.showSpotlight(target);
        if (!target) return;
        if (switchToMapIfEnabled && mapShown) deps.setActivePanel('map');
        else if (deps.connectedClients > 1) flashToast('Marked on Map screen');
    };

    const plotRouteToLandmark = (
        lm: MapLandmark,
        placeId = deps.gameState?.locationId,
        tappedOn?: string,
    ) => {
        const map = deps.locMap;
        if (!map) return;
        const custom = deps.customPinsForLocation.find(cp => cp.id === lm.id);
        const layer = layerOf(map, lm, { custom, tappedOn });
        const { name, carried } = routeName(deps, lm, custom);
        const target = {
            landmarkId: lm.id,
            world: lm.world,
            layerId: layer?.id,
            ...inPlace(placeId),
            ...(carried ? { label: lm.label } : {}),
        };
        const waypoints = routeWaypoints(playerWorld(map, deps.gameState?.position), target);
        deps.broadcastTrail(
            wayfindTrail(custom ? lm.label : false, lm.requiresObjective, waypoints),
        );
        const pin = pinAt(lm.id, placeId);
        if (deps.activePanel !== 'map') revealOnMap(routeToast('to', name, pin, deps.next));
    };

    const setWaypointFromAction = (
        action: WaypointAction,
        fromMapCard = false,
        placeId = deps.gameState?.locationId,
    ) => {
        const from = playerWorld(deps.locMap, deps.positionRef.current ?? deps.gameState?.position);
        const mapName =
            action.landmarkId === undefined ? undefined : deps.pinName(action.landmarkId);
        const name = mapName ?? action.targetName;
        const target = {
            landmarkId: action.landmarkId,
            world: action.world,
            layerId: action.layerId,
            ...inPlace(placeId),
            ...(mapName === undefined ? { label: action.targetName } : {}),
        };
        const waypoints = routeWaypoints(from, target);
        deps.broadcastTrail(
            wayfindTrail(mapName === undefined && name, action.objectiveId, waypoints),
        );
        const pin = pinAt(action.landmarkId, placeId);
        const said = routeToast('to', name, pin, deps.next);
        if (fromMapCard) {
            deps.closeNudgeCard();
            flashToast(said);
        } else if (mapShown) {
            deps.setActivePanel('map');
            flashToast(said);
        } else {
            flashToast(routeToast('sentTo', name, pin, deps.next));
        }
    };

    /** One route through several pins, in the order given (the map orders them by walking distance). */
    const plotRouteThrough = (pins: readonly MapLandmark[], label: string) => {
        const from = playerWorld(deps.locMap, deps.positionRef.current ?? deps.gameState?.position);
        deps.broadcastTrail(trailThrough(pins, label, from, deps.locMap));
        if (deps.activePanel !== 'map') revealOnMap(label);
    };

    return { sendSpotlight, plotRouteToLandmark, plotRouteThrough, setWaypointFromAction };
}

/** A trail from the player (when known) through the pins in order, each on its floor. */
export function trailThrough(
    pins: readonly MapLandmark[],
    label: string,
    from: Position3D | null,
    map: LocationMap | undefined,
): MapTrail {
    const start: MapTrail['waypoints'] = from
        ? [{ label: 'Start', world: [from.x, from.y, from.z] }]
        : [];
    return {
        label,
        waypoints: [
            ...start,
            ...pins.map(lm => {
                const layerId = map && layerOf(map, lm)?.id;
                return {
                    world: lm.world,
                    landmarkId: lm.id,
                    ...(layerId ? { layerId } : {}),
                };
            }),
        ],
    };
}
