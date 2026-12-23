import { useEffect, useRef, useState } from 'react';
import {
    guardNotNull,
    selectMapLayer,
    type LayerSelectionState,
    type LocationMapConfig,
    type MapLayer,
    type Position3D,
} from '@gameslate/sdk';

/**
 * The floor the map shows: the one the player picked, else the one `selectMapLayer` puts them on
 * (re-evaluated as their room or height changes), else the first; and the floor they're on.
 */
export function useMapLayer(
    mapConfig: LocationMapConfig,
    positionRef: { current: Position3D | null },
    roomId: number | undefined,
    yCoord: number | undefined,
) {
    const selectionRef = useRef<LayerSelectionState | null>(null);
    const [manualLayerId, setManualLayerId] = useState<string | null>(null);
    const [, forceLayerTick] = useState(0);

    useEffect(() => {
        const next = selectMapLayer(
            mapConfig,
            positionRef.current,
            selectionRef.current,
            Date.now(),
        );
        if (!selectionRef.current || selectionRef.current.layerId !== next.layerId) {
            selectionRef.current = next;
            forceLayerTick(n => n + 1);
        }
    }, [mapConfig, roomId, yCoord, positionRef]);

    /* the floor the player is on, whichever one is shown */
    const firstLayer = mapConfig.layers[0];
    guardNotNull(firstLayer, 'the map has no floors');
    const playerLayer: MapLayer =
        mapConfig.layers.find(l => l.id === selectionRef.current?.layerId) ?? firstLayer;
    const activeLayer: MapLayer =
        (manualLayerId ? mapConfig.layers.find(l => l.id === manualLayerId) : undefined) ??
        playerLayer;
    /* once the player reaches the floor they picked (a route's "Up to" tag), follow them again */
    useEffect(() => {
        if (manualLayerId !== null && manualLayerId === playerLayer.id) setManualLayerId(null);
    }, [manualLayerId, playerLayer.id]);
    return { activeLayer, playerLayer, manualLayerId, setManualLayerId };
}
