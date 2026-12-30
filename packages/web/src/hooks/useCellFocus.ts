import { useEffect, useRef } from 'react';
import type { MapLayer } from '@mabelguide/sdk';
import { ownFloors } from '../session/sharedLayers.js';
import type { ParsedVectorFloorplan } from '../map/floorplan.js';
import { cellsBounds, type Bounds } from '../map/MapCellMarks.js';
import type { CellFocus, MapPanelProps } from '../map/map-types.js';
import type { useMapView } from './useMapView.js';

/*
 * MAP-30: a tap on a list of map cells opens the map on them: the shown floor if its drawing has
 * them, else the place's next floor that does (each floor's drawing loads before it's read),
 * centred on them; none that does, and the map goes back to the floor it was on.
 */

/* the zoom a single cell opens at, as a spotlit pin does; a place's cells as close as they fit,
 * never below 1x. The camera only zooms in to it (centerOnMapPoint keeps a closer zoom), as a
 * spotlit pin does: a player zoomed in stays zoomed in, centred on the place. */
const CELL_ZOOM = 2.1;
const FIT_MARGIN = 0.6;

export type CellFocusStep =
    | { kind: 'wait' }
    | { kind: 'centre'; bounds: Bounds }
    | { kind: 'show-floor'; layerId: string }
    | { kind: 'nowhere' };

/** What to do next for the cells, on the shown floor, given the floors already looked at. */
export function cellFocusStep(o: {
    cells: readonly string[];
    activeLayerId: string;
    layers: readonly MapLayer[];
    plan: ParsedVectorFloorplan | null;
    settled: boolean;
    looked: ReadonlySet<string>;
}): CellFocusStep {
    if (!o.settled) return { kind: 'wait' };
    const bounds = o.plan ? cellsBounds(o.plan, o.cells) : null;
    if (bounds) return { kind: 'centre', bounds };
    const next = o.layers.find(l => l.id !== o.activeLayerId && !o.looked.has(l.id));
    return next ? { kind: 'show-floor', layerId: next.id } : { kind: 'nowhere' };
}

/** The zoom that shows the box whole, up to a single cell's. */
export function cellFocusZoom(b: Bounds, vbW: number, vbH: number): number {
    const w = Math.max(b.maxU - b.minU, 1e-6);
    const h = Math.max(b.maxV - b.minV, 1e-6);
    return Math.min(CELL_ZOOM, Math.max(1, FIT_MARGIN * Math.min(vbW / w, vbH / h)));
}

export function useCellFocus(o: {
    focus: CellFocus | null;
    onApplied: (seq: number) => void;
    activeLayer: MapLayer;
    layers: readonly MapLayer[];
    plan: ParsedVectorFloorplan | null;
    settled: boolean;
    setManualLayerId: (id: string | null) => void;
    /** turned or tilted: back to top-down first, where the cells' marks are drawn */
    tilted: boolean;
    toTopDown: () => void;
    centerOnMapPoint: (u: number, v: number, minZoom: number) => void;
    vbW: number;
    vbH: number;
}) {
    /* this focus's search: the floors looked at, where it started, and whether it's over (the
     * parent's `applied` arrives a render later) */
    const looked = useRef<{ seq: number; ids: Set<string>; from: string; done: boolean }>({
        seq: -1,
        ids: new Set(),
        from: '',
        done: false,
    });
    const latest = useRef(o);
    latest.current = o;
    const { focus, activeLayer, plan, settled } = o;
    useEffect(() => {
        const c = latest.current;
        if (!focus || focus.applied) return;
        if (looked.current.seq !== focus.seq)
            looked.current = { seq: focus.seq, ids: new Set(), from: activeLayer.id, done: false };
        if (looked.current.done) return;
        const step = cellFocusStep({
            cells: focus.cells,
            activeLayerId: activeLayer.id,
            layers: c.layers,
            plan,
            settled,
            looked: looked.current.ids,
        });
        switch (step.kind) {
            case 'wait':
                return;
            case 'centre': {
                const { bounds: b } = step;
                if (c.tilted) c.toTopDown();
                c.centerOnMapPoint(
                    (b.minU + b.maxU) / 2,
                    (b.minV + b.maxV) / 2,
                    cellFocusZoom(b, c.vbW, c.vbH),
                );
                looked.current.done = true;
                c.onApplied(focus.seq);
                return;
            }
            case 'show-floor':
                looked.current.ids.add(activeLayer.id);
                c.setManualLayerId(step.layerId);
                return;
            case 'nowhere':
                /* back to the floor it was on before the search */
                if (activeLayer.id !== looked.current.from) c.setManualLayerId(looked.current.from);
                looked.current.done = true;
                c.onApplied(focus.seq);
                return;
        }
    }, [focus, activeLayer.id, plan, settled]);
}

/** useCellFocus as the map panel holds it: its props, its floor and its view. */
export function useMapCellFocus(
    p: Pick<MapPanelProps, 'cellFocus' | 'onCellFocusApplied' | 'mapConfig'>,
    layer: { activeLayer: MapLayer; setManualLayerId: (id: string | null) => void },
    v: ReturnType<typeof useMapView>,
) {
    useCellFocus({
        focus: p.cellFocus,
        onApplied: p.onCellFocusApplied,
        activeLayer: layer.activeLayer,
        layers: ownFloors(p.mapConfig.layers),
        plan: v.vectorFloorplan,
        settled: v.floorplanSettled,
        setManualLayerId: layer.setManualLayerId,
        tilted: v.isTiltedOrRotated,
        toTopDown: () => v.setAngles3d({ yawDeg: 0, pitchDeg: 90 }),
        centerOnMapPoint: v.camera.centerOnMapPoint,
        vbW: p.mapConfig.viewBox[0],
        vbH: p.mapConfig.viewBox[1],
    });
}
