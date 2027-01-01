import { useState } from 'react';
import { createEvaluationContext, type MapLandmark, type MapLayer } from '@mabelguide/sdk';
import { exitFloorToShow } from '../map/exitTap.js';
import type { FloorTags } from '../map/MapFloorTags.js';
import type { MapPanelProps } from '../map/map-types.js';
import { floorWithheld } from '../spoilers/floorSpoilers.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import type { FloorLeft } from './useLitExit.js';

/** A tap on a way out that names a floor of the place shown (MAP-639): which floor it goes to, or
 * undefined where its card opens; the tap itself; and the floor just left, for the way back's light. */
export interface ExitFloor {
    floorOf: (lm: MapLandmark) => string | undefined;
    go: (lm: MapLandmark, floorId: string) => void;
    left: FloorLeft | undefined;
}

/** The floor just left, while the floor that tap showed is the one shown, in the place it was left:
 * floor ids repeat between places, so another place's floor of the same name lights nothing. */
export function floorLeftNow(
    tapped: { left: FloorLeft; onFloor: string } | undefined,
    shownFloorId: string,
    placeId: string,
): FloorLeft | undefined {
    return tapped?.onFloor === shownFloorId && tapped.left.placeId === placeId
        ? tapped.left
        : undefined;
}

export function useExitFloor(
    p: Pick<MapPanelProps, 'locationId' | 'mapConfig' | 'gameState' | 'catalogue'>,
    {
        activeLayer,
        floorTags,
        drawn,
    }: {
        activeLayer: MapLayer;
        floorTags: Pick<FloorTags, 'onShowFloor'>;
        /** whether the level draws this way out by name */
        drawn: (lm: MapLandmark) => boolean;
    },
): ExitFloor {
    const { scope } = useSpoilers();
    const [tapped, setTapped] = useState<{ left: FloorLeft; onFloor: string } | undefined>(
        undefined,
    );
    const ctx = p.catalogue && p.gameState ? createEvaluationContext(p.catalogue, p.gameState) : {};
    const floorOf = (lm: MapLandmark) =>
        exitFloorToShow(lm, {
            here: p.locationId,
            shown: drawn(lm),
            shownFloor: activeLayer.id,
            floorOpenable: id =>
                p.mapConfig.layers.some(
                    l => l.id === id && !floorWithheld(l, scope.level, p.gameState, ctx),
                ),
        });
    const go = (lm: MapLandmark, floorId: string) => {
        const target = p.mapConfig.layers.find(l => l.id === floorId);
        /* the camera goes to the way back there when there is one, else where this way out stood */
        const back = target?.landmarks.find(
            b => b.opensFloor === activeLayer.id && (b.opensPlace ?? p.locationId) === p.locationId,
        );
        setTapped({ left: { floorId: activeLayer.id, placeId: p.locationId }, onFloor: floorId });
        floorTags.onShowFloor({ floor: floorId, focus: (back ?? lm).world });
    };
    /* only on the floor the tap showed: a floor picked by hand later lights nothing (MAP-640) */
    const left = floorLeftNow(tapped, activeLayer.id, p.locationId);
    return { floorOf, go, left };
}
