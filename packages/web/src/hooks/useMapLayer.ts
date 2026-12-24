import { useSpoilers } from '../widgets/Spoilers.js';
import { floorsDrawn, floorWithheld } from '../spoilers/floorSpoilers.js';
import { useEffect, useRef, useState } from 'react';
import {
    guardNotNull,
    selectMapLayer,
    type LayerSelectionState,
    type LocationMapConfig,
    type GameState,
    type MapLayer,
    type Position3D,
} from '@gameslate/sdk';

/**
 * The floor the map shows: the one the player picked, else the one `selectMapLayer` puts them on
 * (re-evaluated as their room or height changes), else the first not withheld; and the floor they're on.
 */
export function useMapLayer(p: {
    mapConfig: LocationMapConfig;
    positionRef: { current: Position3D | null };
    roomId?: number;
    yCoord?: number;
    gameState: GameState | null;
}) {
    const { mapConfig, positionRef, roomId, yCoord } = p;
    const { scope } = useSpoilers();
    const withheld = (floor: MapLayer) => floorWithheld(floor, scope.level, p.gameState);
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
    const selected: MapLayer =
        mapConfig.layers.find(l => l.id === selectionRef.current?.layerId) ?? firstLayer;
    /* with no position the first floor is a guess, not the player's: not one the level withholds
     * (SPOILERS-36) */
    const playerLayer: MapLayer =
        positionRef.current === null && withheld(selected)
            ? (mapConfig.layers.find(l => !withheld(l)) ?? selected)
            : selected;
    const activeLayer: MapLayer =
        (manualLayerId ? mapConfig.layers.find(l => l.id === manualLayerId) : undefined) ??
        playerLayer;
    /* once the player reaches the floor they picked (a route's "Up to" tag), follow them again */
    useEffect(() => {
        if (manualLayerId !== null && manualLayerId === playerLayer.id) setManualLayerId(null);
    }, [manualLayerId, playerLayer.id]);
    /* the floors the list draws: the shown one and the player's stay (SPOILERS-36) */
    const floors = floorsDrawn(
        mapConfig.layers,
        [activeLayer.id, playerLayer.id],
        scope.level,
        p.gameState,
    );
    return { activeLayer, playerLayer, floors, manualLayerId, setManualLayerId };
}
