import { useId, useRef } from 'react';
import { routeDestination, waypointLayer } from './map-focus.js';
import { restoreFollow, takeReturnLayer, useMirrorFollow } from '../hooks/useFollowMemo.js';
import { useOnPlaceChange } from '../hooks/useOnPlaceChange.js';
import { useMapGestures } from '../hooks/useMapGestures.js';
import { useMapLayer } from '../hooks/useMapLayer.js';
import { useMapPopovers, type MapPopovers } from '../hooks/useMapPopovers.js';
import { useMapRouting, type MapElements } from '../hooks/useMapRouting.js';
import { useFocusOnArrival, useMapView } from '../hooks/useMapView.js';
import { useMapCellFocus } from '../hooks/useCellFocus.js';
import { useVisiblePins } from '../hooks/useVisiblePins.js';
import { MapBottomBar, MapChromeLayer, MapPopoverLayer, MapViewport } from './MapPanelParts.js';
import type { MapPanelProps } from './map-types.js';

/* Tapping the route banner zooms to at least this on its destination. */
const BANNER_FOCUS_ZOOM = 2.05;
/* Zoom (percent) past which the stage gets its zoomed and detail styles. */
const ZOOMED_PCT = 102;
const DETAIL_ZOOM_PCT = 145;

function useMapElements(): MapElements {
    return {
        stage: useRef<HTMLDivElement | null>(null),
        viewport: useRef<HTMLDivElement | null>(null),
        playerPin: useRef<HTMLDivElement | null>(null),
        walkedLine: useRef<SVGPolylineElement | null>(null),
        routePath: useRef<SVGPathElement | null>(null),
        routeCasing: useRef<SVGPathElement | null>(null),
        wayfindArrow: useRef<SVGSVGElement | null>(null),
        wayfindDist: useRef<HTMLSpanElement | null>(null),
    };
}

/** The route banner's text: the AI route's label, else the spotlit pin's, else none. */
function bannerLabelFor(p: Pick<MapPanelProps, 'activeTrail' | 'spotlight'>): string | null {
    const trail = p.activeTrail?.trail;
    if (trail && !trail.nudgeOnly) return trail.label;
    const target = p.spotlight?.target;
    return target ? (target.label ?? 'Pinned Location') : null;
}

/* Pan, pinch, tilt and long-press on the stage. */
function useStageGestures(v: ReturnType<typeof useMapView>, pop: MapPopovers, el: MapElements) {
    const { camera } = v;
    useMapGestures({
        ...pop.gestureRefs,
        stageElRef: el.stage,
        camRef: camera.camRef,
        applyCameraDom: camera.applyCameraDom,
        syncHudState: camera.syncHudState,
        clampPan: camera.clampPan,
        angles3dRef: v.angles3dRef,
        setAngles3d: v.setAngles3d,
        gesturesEnabledRef: v.gesturesEnabledRef,
        hasMeshRef: v.hasMeshRef,
        recomputeStageGeometryRef: v.recomputeStageGeometryRef,
        zoomAroundPointRef: v.zoomAroundPointRef,
    });
}

const zoomClassFor = (zoomPct: number) =>
    `${zoomPct > ZOOMED_PCT ? 'is-zoomed' : ''} ${zoomPct >= DETAIL_ZOOM_PCT ? 'is-detail-zoom' : ''}`;

/* The stage is focusable, so + and − zoom it from the keyboard, and says so (MAP-43). */
function useZoomKeysA11y() {
    const hintId = useId();
    return {
        attrs: {
            tabIndex: 0,
            role: 'region',
            'aria-label': 'Map',
            'aria-keyshortcuts': 'Plus -',
            'aria-describedby': hintId,
        },
        hint: (
            <span id={hintId} className="visually-hidden">
                Press + or − to zoom the map.
            </span>
        ),
    };
}

export function MapPanel(p: MapPanelProps) {
    const { mapConfig } = p;
    const el = useMapElements();
    const layer = useMapLayer(p);
    const { activeLayer, playerLayer } = layer;
    const localAssetsRev = p.localAssetsRev ?? '';
    const v = useMapView({
        ...p,
        activeLayer,
        setManualLayerId: layer.setManualLayerId,
        localAssetsRev,
        localImageExt: p.localImageExt,
        stageElRef: el.stage,
        viewportElRef: el.viewport,
    });
    const { camera } = v;
    const trail = p.activeTrail?.trail ?? null;
    /* A new place resets the view. Keyed on the place, not the map config object: that object is
     * also replaced when map data loads or refreshes in the same place, which must not close a
     * note being written or reset the zoom. It must come before useFocusOnArrival: effects run in
     * order, and a reset after the focus would undo a spotlight the panel opened with. (The
     * reset only runs after render, when `pop` below exists.) */
    useOnPlaceChange(`${p.gameId ?? ''}:${p.locationId}`, () => {
        /* ITEMS-76: another place's map opens on the floor that holds the pin */
        layer.setManualLayerId(p.viewing?.layerId ?? takeReturnLayer(p.followMemo));
        pop.closeAll();
        v.resetForNewPlace();
        restoreFollow(p.followMemo, camera);
    });
    useMirrorFollow(p, v.hudState.follow, camera);
    const routing = useMapRouting(p, { activeLayer, playerLayer, localAssetsRev, v, el });
    useFocusOnArrival({ ...p, ...v, ...routing, activeLayer, layers: mapConfig.layers });
    useMapCellFocus(p, layer, v);
    const pins = useVisiblePins(p, activeLayer, v);
    const pop = useMapPopovers({
        ...p,
        view: v.view3d,
        tilted: v.isTiltedOrRotated,
        viewBox: mapConfig.viewBox,
        viewportElRef: el.viewport,
        stageCenterPoint: camera.stageCenterPoint,
        nudgeHighlight: pins.nudgeHighlight,
        destination: pins.destination,
    });
    useStageGestures(v, pop, el);

    const routeDest = routeDestination(trail);
    /* Tapping the banner centres the map on the destination; for a nudge, reopens its hint card. */
    const centerOnRouteDestination = () => {
        if (routeDest) {
            const at = waypointLayer(routeDest, mapConfig.layers, activeLayer, routing.nav);
            v.centerCameraOnWorld({ world: routeDest.world, layer: at }, BANNER_FOCUS_ZOOM);
        } else if (trail?.nudgeOnly) {
            pop.showSpotHint(p.getSpotHint(pins.destination(), p.locationId));
        }
    };
    const parts = { p, activeLayer, playerLayer, v, pins, pop, el };
    /* back to following the player's floor when it's theirs */
    const zoomKeys = useZoomKeysA11y();
    const showFloor = (id: string) => layer.setManualLayerId(id === playerLayer.id ? null : id);

    return (
        <div className="fm-map-panel">
            <div
                ref={el.stage}
                className={`map-stage is-flexible-stage ${zoomClassFor(v.hudState.zoomPct)}`}
                {...zoomKeys.attrs}
                onClick={pop.onStageClick}
                onContextMenu={pop.onStageContextMenu}
            >
                {zoomKeys.hint}
                <MapChromeLayer {...parts} {...layer} />
                <MapPopoverLayer {...parts} nav={routing.nav} canPass={routing.canPass} />
                <MapViewport
                    {...parts}
                    floorChanges={routing.floorChanges}
                    onShowFloor={showFloor}
                />
                <MapBottomBar
                    {...parts}
                    bannerLabel={bannerLabelFor(p)}
                    wayfinding={routeDest !== null}
                    onCenter={centerOnRouteDestination}
                    navProblem={routing.navProblem}
                    mapsBuild={p.mapsBuild}
                />
            </div>
        </div>
    );
}
