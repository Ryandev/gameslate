import { useEffect, useRef } from 'react';
import type { MapLayer } from '@mabelguide/sdk';
import type { MapPanelProps } from '../map/map-types.js';
import type { useMapView } from './useMapView.js';

/**
 * MAP-633: the player's own floor opens close to them, once: when its drawing is read and the game says
 * where they are. A floor they walk onto opens too, while the view is still the Map's own; another
 * place's map, a floor picked by hand and cells asked for from a list are left as they are.
 */
export function useCloseStart(
    p: Pick<MapPanelProps, 'gameId' | 'locationId' | 'viewing' | 'cellFocus' | 'gameState'>,
    { activeLayer, playerLayer }: { activeLayer: MapLayer; playerLayer: MapLayer },
    v: Pick<ReturnType<typeof useMapView>, 'camera' | 'vectorFloorplan' | 'floorplanSettled'>,
): void {
    const { camera, vectorFloorplan, floorplanSettled } = v;
    const last = useRef<{ place: string; floor: string | null } | null>(null);
    const place = `${p.gameId ?? ''}:${p.locationId}`;
    const floor = activeLayer.id;
    const visiting = p.viewing !== undefined;
    const cellsAsked = p.cellFocus !== null && !p.cellFocus.applied;
    const own = floor === playerLayer.id;
    const ready = floorplanSettled && own && p.gameState?.position != null && !cellsAsked;
    /* a first position may still be the last place's, off this floor: it opens once theirs comes */
    const placed = ready && camera.playerPoint() !== null;
    useEffect(() => {
        /* a place left before it was ready counts: back from it, this one opens again */
        if (visiting || last.current?.place !== place) last.current = null;
        /* back from another floor it opens again, while the view is still the Map's */
        else if (!own && last.current) last.current.floor = null;
        if (visiting || !ready) return;
        if (last.current?.floor === floor) return;
        camera.openFloor();
        /* a drawing that did not come is asked for again (MAP-594), and opens the floor then */
        if (vectorFloorplan && placed) last.current = { place, floor };
    }, [camera, place, floor, own, visiting, ready, placed, vectorFloorplan]);
}
