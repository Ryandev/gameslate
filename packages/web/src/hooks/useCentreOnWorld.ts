import { useEffect, useRef, type MutableRefObject } from 'react';
import { layerViewBox, type MapLayer } from '@mabelguide/sdk';
import type { FocusPoint } from '../map/map-focus.js';
import { findProjectWorldToMap3D, type Camera3DAngles } from '../map/map-projection.js';
import type { useMapCamera } from './useMapCamera.js';

/**
 * The camera's way to centre on a world point of a floor, in that floor's own canvas units: at
 * once on the floor shown, and, for another floor with a canvas of its own (MAP-500), once that
 * floor shows (the camera's units are the shown floor's until then).
 */
export function useCentreOnWorld(o: {
    activeLayer: MapLayer;
    vb: readonly [number, number];
    placeViewBox: [number, number] | undefined;
    setManualLayerId: (id: string | null) => void;
    camera: ReturnType<typeof useMapCamera>['camera'];
    angles3dRef: MutableRefObject<Camera3DAngles>;
    pivotYRef: MutableRefObject<number>;
}) {
    const { activeLayer, camera } = o;
    const [vbW, vbH] = o.vb;
    const after = useRef<{ layerId: string; u: number; v: number; minZoom: number } | null>(null);
    useEffect(() => {
        const at = after.current;
        if (!at || at.layerId !== activeLayer.id) return;
        after.current = null;
        camera.centerOnMapPoint(at.u, at.v, at.minZoom);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once the floor and its canvas show
    }, [activeLayer.id, vbW, vbH]);

    return ({ world, layer, floorUnknown }: FocusPoint, minZoom: number) => {
        const [tw, th] = layerViewBox({ viewBox: o.placeViewBox ?? [vbW, vbH] }, layer);
        const view = {
            layer,
            vbW: tw,
            vbH: th,
            angles: o.angles3dRef.current,
            pivotY: o.pivotYRef.current,
        };
        const [x, y, z] = world;
        const uv = findProjectWorldToMap3D(view, { x, y, z, headingDeg: 0 });
        const switching = layer.id !== activeLayer.id;
        /* also for the floor shown: a Map just opened shows its first floor until it finds the
         * player's. A pick of the player's own is dropped again (useMapLayer). A point whose floor
         * nothing says picks none: the shown one may be that first guess. */
        if (!floorUnknown) o.setManualLayerId(layer.id);
        /* behind a camera floor's camera there is nowhere on its picture to centre on (MAP-549):
         * the floor still shows, where it was */
        if (!uv) return;
        if (switching && (tw !== vbW || th !== vbH)) {
            after.current = { layerId: layer.id, u: uv.u, v: uv.v, minZoom };
            return;
        }
        camera.centerOnMapPoint(uv.u, uv.v, minZoom, floorUnknown ? null : layer.id);
    };
}
