import type { GameState, MapLandmark, MapTrail, Position3D, SpotlightTarget } from '@gameslate/sdk';
import type { MutableRefObject } from 'react';
import type { PanelId, WaypointAction } from '../settings/appConfig.js';
import type { LocationMap } from '../chat/nudge.js';
import { routeWaypoints } from '../chat/nudge.js';
import { noteLayer } from './map-focus.js';
import { WAYFIND_WORD } from './route-words.js';
import type { ClientWsMessage, CustomMapPin } from '@gameslate/sdk';

export interface WayfindingDeps {
    gameState: GameState | null;
    positionRef: MutableRefObject<Position3D | null>;
    locMap: LocationMap | undefined;
    customPinsForLocation: CustomMapPin[];
    /** what this screen's level calls a pin of the map (SPOILERS-60); undefined: not a pin of it.
     * A pin of the map goes to the other screens as its id alone, a note of the player's with its
     * label (SPOILERS-62). */
    pinName: (pinId: string) => string | undefined;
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

/** Pointing at things on the map: spotlights and waypoint routes, shared with every screen. */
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
        deps.send(
            target
                ? {
                      type: 'spotlight',
                      objectiveId: target.objectiveId,
                      landmarkId: target.landmarkId,
                      label: target.label,
                  }
                : { type: 'spotlight', clear: true },
        );
        deps.showSpotlight(target);
        if (!target) return;
        if (switchToMapIfEnabled && mapShown) deps.setActivePanel('map');
        else if (deps.connectedClients > 1) flashToast('Marked on Map screen');
    };

    const plotRouteToLandmark = (lm: MapLandmark) => {
        const map = deps.locMap;
        if (!map) return;
        const custom = deps.customPinsForLocation.find(cp => cp.id === lm.id);
        const layer = custom
            ? map.layers.length > 0
                ? noteLayer(custom, map.layers)
                : undefined
            : map.layers.find(l => l.landmarks.some(x => x.id === lm.id));
        const name = custom ? lm.label : (deps.pinName(lm.id) ?? lm.label);
        const target = {
            landmarkId: lm.id,
            world: lm.world,
            layerId: layer?.id,
            ...(custom ? { label: lm.label } : {}),
        };
        const waypoints = routeWaypoints(deps.gameState?.position, target);
        deps.broadcastTrail(
            wayfindTrail(custom ? lm.label : false, lm.requiresObjective, waypoints),
        );
        if (deps.activePanel !== 'map') revealOnMap(`Wayfinding to ${name}`);
    };

    const setWaypointFromAction = (action: WaypointAction, fromMapCard = false) => {
        const from = deps.positionRef.current ?? deps.gameState?.position ?? null;
        const mapName =
            action.landmarkId === undefined ? undefined : deps.pinName(action.landmarkId);
        const name = mapName ?? action.targetName;
        const target = {
            landmarkId: action.landmarkId,
            world: action.world,
            layerId: action.layerId,
            ...(mapName === undefined ? { label: action.targetName } : {}),
        };
        const waypoints = routeWaypoints(from, target);
        deps.broadcastTrail(
            wayfindTrail(mapName === undefined && name, action.objectiveId, waypoints),
        );
        if (fromMapCard) {
            deps.closeNudgeCard();
            flashToast(`Wayfinding to ${name}`);
        } else if (mapShown) {
            deps.setActivePanel('map');
            flashToast(`Wayfinding to ${name}`);
        } else {
            flashToast(`Waypoint sent to Map: ${name}`);
        }
    };

    /** One route through several pins, in the order given (the map orders them by walking distance). */
    const plotRouteThrough = (pins: readonly MapLandmark[], label: string) => {
        const from = deps.positionRef.current ?? deps.gameState?.position ?? null;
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
    const layerOf = (lm: MapLandmark) =>
        map?.layers.find(l => l.landmarks.some(x => x.id === lm.id))?.id;
    const start: MapTrail['waypoints'] = from
        ? [{ label: 'Start', world: [from.x, from.y, from.z] }]
        : [];
    return {
        label,
        waypoints: [
            ...start,
            ...pins.map(lm => {
                const layerId = layerOf(lm);
                return {
                    label: lm.label,
                    world: lm.world,
                    landmarkId: lm.id,
                    ...(layerId ? { layerId } : {}),
                };
            }),
        ],
    };
}
