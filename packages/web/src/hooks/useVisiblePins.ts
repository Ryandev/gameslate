import { useMemo } from 'react';
import type { MapLandmark, MapLayer } from '@gameslate/sdk';
import { getLandmarkDoneState } from '../llm.js';
import { isSpotlit } from '../map-focus.js';
import { nudgeHighlightFor, routeWaypointsFor } from '../MapLayers.js';
import type { MapPanelProps } from '../map-types.js';
import { noteLandmark } from '../MapPins.js';
import { isPinVisible } from '../pinVisibility.js';
import { useLiveActors } from './useLiveActors.js';
import type { useMapView } from './useMapView.js';

/** Whether a pin category shows: the player's choice for this game, else the pack's default. */
export function categoryShownFor(
    p: Pick<MapPanelProps, 'mapOptions' | 'gameId' | 'pinCategories'>,
) {
    return (id: string): boolean =>
        p.mapOptions.pinCategories?.[`${p.gameId ?? ''}:${id}`] ??
        p.pinCategories.find(c => c.id === id)?.shownByDefault ??
        true;
}

/**
 * What the map draws on this floor: the pins that pass the player's filters, their own notes,
 * live actors, and the AI route's highlight and waypoints.
 */
export function useVisiblePins(
    p: Pick<
        MapPanelProps,
        | 'gameId'
        | 'gameState'
        | 'manualDoneForGame'
        | 'pinRules'
        | 'pinCategories'
        | 'mapOptions'
        | 'mapConfig'
        | 'activeObjectiveIds'
        | 'customPinsForLocation'
        | 'spotlight'
        | 'activeTrail'
    >,
    activeLayer: MapLayer,
    v: Pick<ReturnType<typeof useMapView>, 'view3d' | 'roomPolygons' | 'isTiltedOrRotated'>,
) {
    const { gameState, manualDoneForGame, pinRules, mapOptions } = p;
    const trail = p.activeTrail?.trail ?? null;
    const spotTarget = p.spotlight?.target ?? null;
    const isSpotlighted = (lm: MapLandmark) => isSpotlit(lm, spotTarget, trail);
    const actors = useLiveActors(gameState, mapOptions, activeLayer, p.mapConfig.layers);
    const categoryShown = categoryShownFor(p);
    /* Opened chests and marked pins stay, greyed out, unless the player hides completed ones. */
    const landmarks = activeLayer.landmarks.filter(lm =>
        isPinVisible(lm, {
            gameState,
            manualDoneForGame,
            pinRules,
            mapOptions,
            liveNpcCoveredRooms: actors.npcCoveredRooms,
            liveCoveredRooms: actors.enemyCoveredRooms,
            activeObjectiveIds: p.activeObjectiveIds,
            isSpotlighted,
            categoryShown,
        }),
    );
    /* Recomputed every render: whether a note shows depends on the spotlight and route too. */
    const notes = p.customPinsForLocation.filter(cp => {
        if (cp.layerId !== activeLayer.id) return false;
        const synth = noteLandmark(cp);
        if (isSpotlighted(synth)) return true;
        if (mapOptions.showCustomNotes === false) return false;
        const done = getLandmarkDoneState(synth, gameState, manualDoneForGame, pinRules);
        return !(done.done && mapOptions.hideCompleted);
    });
    /* A nudge highlights only a local target, never a room that is most of the map. */
    const { view3d, roomPolygons, isTiltedOrRotated: tilted } = v;
    const nudgeHighlight = useMemo(
        () => nudgeHighlightFor(trail, view3d, roomPolygons, tilted),
        [trail, view3d, roomPolygons, tilted],
    );
    const waypoints = useMemo(() => routeWaypointsFor(trail, view3d), [trail, view3d]);
    return { landmarks, notes, actors, isSpotlighted, categoryShown, nudgeHighlight, waypoints };
}
