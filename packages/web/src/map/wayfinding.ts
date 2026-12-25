import type { GameState, MapLandmark, MapTrail, Position3D, SpotlightTarget } from '@gameslate/sdk';
import type { MutableRefObject } from 'react';
import type { PanelId, WaypointAction } from '../settings/appConfig.js';
import type { LocationMap } from '../chat/nudge.js';
import { routeWaypoints } from '../chat/nudge.js';
import { noteLayer } from './map-focus.js';
import type { ClientWsMessage, CustomMapPin } from '@gameslate/sdk';

export interface WayfindingDeps {
    gameState: GameState | null;
    positionRef: MutableRefObject<Position3D | null>;
    locMap: LocationMap | undefined;
    customPinsForLocation: CustomMapPin[];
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
        /* this screen has no walk graphs, so a note whose floor is gone goes by the first one */
        const layer = custom
            ? noteLayer(custom, map.layers, null)
            : map.layers.find(l => l.landmarks.some(x => x.id === lm.id));
        const target = { landmarkId: lm.id, world: lm.world, label: lm.label, layerId: layer?.id };
        deps.broadcastTrail({
            label: `Wayfind: ${lm.label}`,
            objectiveId: lm.requiresObjective,
            waypoints: routeWaypoints(deps.gameState?.position, target),
        });
        if (deps.activePanel !== 'map') revealOnMap(`Wayfinding to ${lm.label}`);
    };

    const setWaypointFromAction = (action: WaypointAction, fromMapCard = false) => {
        const from = deps.positionRef.current ?? deps.gameState?.position ?? null;
        const target = {
            landmarkId: action.landmarkId,
            world: action.world,
            label: action.targetName,
            layerId: action.layerId,
        };
        deps.broadcastTrail({
            label: `Wayfind: ${action.targetName}`,
            objectiveId: action.objectiveId,
            waypoints: routeWaypoints(from, target),
        });
        if (fromMapCard) {
            deps.closeNudgeCard();
            flashToast(`Wayfinding to ${action.targetName}`);
        } else if (mapShown) {
            deps.setActivePanel('map');
            flashToast(`Wayfinding to ${action.targetName}`);
        } else {
            flashToast(`Waypoint sent to Map: ${action.targetName}`);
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
