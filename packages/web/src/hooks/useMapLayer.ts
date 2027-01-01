import { useEffect, useMemo, useRef, useState } from 'react';
import { ownFloors } from '../session/sharedLayers.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import { floorsDrawn, floorWithheld } from '../spoilers/floorSpoilers.js';
import {
    createEvaluationContext,
    guardNotNull,
    selectMapLayer,
    type Catalogue,
    type LayerSelectionState,
    type LocationMapConfig,
    type GameState,
    type MapLayer,
    type Position3D,
} from '@mabelguide/sdk';

/* The floor the player picked, or one named on arrival (a way out's `opensFloor`, MAP-639), unless the
 * level holds it back while another floor can be opened: a floor picked when none is listed is the
 * SPOILERS-36 case. */
function pickedFloor(
    floors: readonly MapLayer[],
    id: string | null,
    withheld: (floor: MapLayer) => boolean,
): MapLayer | undefined {
    const picked = id ? floors.find(l => l.id === id) : undefined;
    const held =
        picked !== undefined && withheld(picked) && floors.some(l => l !== picked && !withheld(l));
    return held ? undefined : picked;
}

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
    catalogue?: Catalogue;
}) {
    const { mapConfig, positionRef, roomId, yCoord } = p;
    const { scope } = useSpoilers();
    /* a floor's reveal resolves `{ mission }` against the catalogue, as a counter's does (SPOILERS-40) */
    const ctx = p.catalogue && p.gameState ? createEvaluationContext(p.catalogue, p.gameState) : {};
    const withheld = (floor: MapLayer) => floorWithheld(floor, scope.level, p.gameState, ctx);
    const selectionRef = useRef<LayerSelectionState | null>(null);
    const [manualLayerId, setManualLayerId] = useState<string | null>(null);
    const [, forceLayerTick] = useState(0);
    const [rechoose, setRechoose] = useState(0);

    /* the Map opens on and follows the place's own floors: a shared floor is only ever picked
     * (MAP-509) */
    const ownConfig = useMemo(
        () => ({ ...mapConfig, layers: ownFloors(mapConfig.layers) }),
        [mapConfig],
    );
    useEffect(() => {
        const now = Date.now();
        const position = positionRef.current;
        const next = selectMapLayer(ownConfig, position, selectionRef.current, now);
        if (!selectionRef.current || selectionRef.current.layerId !== next.layerId) {
            selectionRef.current = next;
            forceLayerTick(n => n + 1);
        }
        /* a change the hold put off is made when the hold ends, though nothing else changed
         * (MAP-596); with no position nothing is chosen, so nothing waits */
        if (!position) return undefined;
        const wanted = selectMapLayer(ownConfig, position, null, now).layerId;
        if (wanted === next.layerId) return undefined;
        const timer = setTimeout(
            () => setRechoose(n => n + 1),
            ownConfig.hysteresisMs - (now - next.switchedAtMs),
        );
        return () => clearTimeout(timer);
    }, [ownConfig, roomId, yCoord, positionRef, rechoose]);

    /* the floor the player is on, whichever one is shown */
    const firstLayer = ownConfig.layers[0];
    guardNotNull(firstLayer, 'the map has no floors');
    const selected: MapLayer =
        mapConfig.layers.find(l => l.id === selectionRef.current?.layerId) ?? firstLayer;
    /* with no position the first floor is a guess, not the player's: not one the level withholds
     * (SPOILERS-36) */
    const guessed = positionRef.current === null && withheld(selected);
    const notWithheld = guessed ? ownConfig.layers.find(l => !withheld(l)) : undefined;
    /* every floor withheld: the first opens, unnamed and unlisted (SPOILERS-42) */
    const unnamed = guessed && notWithheld === undefined;
    const playerLayer: MapLayer = unnamed ? { ...selected, name: '' } : (notWithheld ?? selected);
    const activeLayer: MapLayer =
        pickedFloor(mapConfig.layers, manualLayerId, withheld) ?? playerLayer;
    /* once the player reaches the floor they picked (a route's "Up to" tag), follow them again */
    useEffect(() => {
        if (manualLayerId !== null && manualLayerId === playerLayer.id) setManualLayerId(null);
    }, [manualLayerId, playerLayer.id]);
    /* the floors the list draws: the shown one and the player's stay (SPOILERS-36); when the player's
     * is a guess (SPOILERS-42) it is neither listed nor kept, and only a floor picked stays */
    const floors =
        unnamed && activeLayer.id === playerLayer.id
            ? []
            : floorsDrawn(
                  mapConfig.layers,
                  unnamed ? [activeLayer.id] : [activeLayer.id, playerLayer.id],
                  {
                      level: scope.level,
                      state: p.gameState,
                      ctx,
                  },
              );
    return { activeLayer, playerLayer, floors, manualLayerId, setManualLayerId };
}
