import { useId, useMemo, useRef } from 'react';
import { layerViewBox } from '@mabelguide/sdk';
import { isSharedFloor } from '../session/sharedLayers.js';
import { useArrivalFloor } from './arrivalFloor.js';
import { useOwnFloor } from '../hooks/useSharedFloorFollow.js';
import { withOwnPlaceOpening } from './openPlace.js';
import { useFloorTags } from '../hooks/useFloorTags.js';
import { routeDestination, waypointFocus } from './map-focus.js';
import {
    followOnOpening,
    forgetOtherGamesPress,
    takeReturnLayer,
    useMirrorFollow,
} from '../hooks/useFollowMemo.js';
import { useOnPlaceChange } from '../hooks/useOnPlaceChange.js';
import { useMapGestures } from '../hooks/useMapGestures.js';
import { useMapLayer } from '../hooks/useMapLayer.js';
import { useMapPopovers, type MapPopovers } from '../hooks/useMapPopovers.js';
import { useMapRouting, type MapElements } from '../hooks/useMapRouting.js';
import { useFocusOnArrival, useMapView, useTiltOf } from '../hooks/useMapView.js';
import { useMapCellFocus } from '../hooks/useCellFocus.js';
import { useCloseStart } from '../hooks/useCloseStart.js';
import { useVisiblePins } from '../hooks/useVisiblePins.js';
import { useBaseMap } from './useBaseMap.js';
import { MapBottomBar } from './MapBottomBar.js';
import { MapChromeLayer, MapPopoverLayer, MapViewport } from './MapPanelParts.js';
import { nextOf } from './nextOf.js';
import type { MapPanelProps } from './map-types.js';
import { isNextPin, routeBanner, type NextNaming, type PinAt } from './route-words.js';
import { HELD_PIN_NAME, pinNameOnMap } from '../spoilers/pinSpoilers.js';
import { useSpoilers } from '../widgets/Spoilers.js';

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

const pinOf = (pinId: string | undefined, placeId: string): PinAt | undefined =>
    pinId === undefined ? undefined : { pinId, placeId };

/** The chip of a held-back pin shown on the Map: Next's own pin (the same id in its place, SPOILERS-75) says the
 * step's title, any other a word, never "?" nor the pin's name (SPOILERS-76). */
function shownHeldWords(pin: PinAt | undefined, next: NextNaming | null) {
    return pin && isNextPin(pin, next) ? next.title : 'Shown on the map';
}

/** The route banner's text: the route's words with its pins named at this screen's level
 * (SPOILERS-61), else the spotlit pin's, else none. */
function bannerLabelFor(
    p: Pick<
        MapPanelProps,
        'activeTrail' | 'spotlight' | 'nextPinId' | 'nextStepTitle' | 'nextPlaceId' | 'locationId'
    >,
    nameOf: (pinId: string) => string | undefined,
): string | null {
    const trail = p.activeTrail?.trail;
    const next = nextOf(p);
    if (trail && !trail.nudgeOnly) return routeBanner(trail, nameOf, next);
    const target = p.spotlight?.target;
    if (!target) return null;
    /* SPOILERS-65: a spotlit pin of the map is named as this level names it, whatever label came */
    const named = target.landmarkId === undefined ? undefined : nameOf(target.landmarkId);
    if (named === HELD_PIN_NAME)
        return shownHeldWords(pinOf(target.landmarkId, p.locationId), next);
    return named ?? target.label ?? 'Pinned Location';
}

/** What this screen's level calls a pin of the map's floors (SPOILERS-60). */
function usePinNamer(p: MapPanelProps) {
    const { scope } = useSpoilers();
    return (pinId: string) =>
        pinNameOnMap(pinId, p.mapConfig.layers, p.locationId, {
            scope,
            state: p.gameState,
            pinRules: p.pinRules,
            manualDoneForGame: p.manualDoneForGame,
            pinCategories: p.pinCategories,
        });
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
        tookZoom: camera.tookZoom,
        tookDrag: camera.tookDrag,
        angles3dRef: v.angles3dRef,
        setAngles3d: v.setAngles3d,
        gesturesEnabledRef: v.gesturesEnabledRef,
        canTiltRef: v.canTiltRef,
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

/** The panel's props with the map's canvas as the shown floor's (MAP-500): the props themselves,
 * as they were, for a floor with no `viewBox` of its own. */
function useShapedProps(p: MapPanelProps, floor: { viewBox?: readonly [number, number] }) {
    const [w, h] = layerViewBox(p.mapConfig, floor);
    const own = floor.viewBox !== undefined;
    const mapConfig = useMemo(() => {
        const viewBox: [number, number] = [w, h];
        return own ? { ...p.mapConfig, viewBox } : p.mapConfig;
    }, [p.mapConfig, own, w, h]);
    return own ? { ...p, mapConfig, placeViewBox: p.mapConfig.viewBox } : p;
}

/* Where the Map goes by itself, in this order: what another screen asked for, then the player's own
 * floor where nothing was (MAP-633). */
function useArrivals(
    p: MapPanelProps,
    layer: ReturnType<typeof useMapLayer>,
    v: ReturnType<typeof useMapView>,
    routing: ReturnType<typeof useMapRouting>,
) {
    const { activeLayer } = layer;
    v.camera.levelIsKept = p.viewing === undefined && !isSharedFloor(activeLayer);
    /* the player's press of Follow and their level outlast the panel */
    if (p.followMemo) {
        forgetOtherGamesPress(p.followMemo, p.gameId);
        v.camera.followPress = p.followMemo.press;
        v.camera.chosenLevel = p.followMemo.level;
    }
    useFocusOnArrival({ ...p, ...v, ...routing, activeLayer, layers: p.mapConfig.layers });
    useMapCellFocus(p, layer, v);
    useCloseStart(p, layer, v);
}

/** What the shown floor is drawn with, and whether that lets it be tilted. */
function useFloorPicture(
    p: MapPanelProps,
    v: ReturnType<typeof useMapView>,
    { activeLayer, playerLayer }: ReturnType<typeof useMapLayer>,
) {
    const baseMap = useBaseMap(p, v, activeLayer, playerLayer);
    useTiltOf(v, { tilts: baseMap.tilts, isFlat: baseMap.sheet !== null });
    return baseMap;
}

export function MapPanel(props: MapPanelProps) {
    const layer = useMapLayer(props);
    const { activeLayer, playerLayer } = layer;
    const showOwn = useRef<() => void>(() => undefined);
    const p = withOwnPlaceOpening(useShapedProps(props, activeLayer), () => showOwn.current());
    const el = useMapElements();
    const localAssetsRev = p.localAssetsRev ?? '';
    const v = useMapView({
        ...p,
        activeLayer,
        playerHere: activeLayer.id === playerLayer.id && p.viewing === undefined,
        setManualLayerId: layer.setManualLayerId,
        localAssetsRev,
        stageElRef: el.stage,
        viewportElRef: el.viewport,
    });
    const { camera } = v;
    const arrive = useArrivalFloor(props);
    const clearFloor = useOwnFloor({ layer, camera, follow: v.hudState.follow, showOwn });
    /* A new place resets the view. Keyed on the place, not the map config object, which is also replaced
     * when map data loads in the same place (that must not close a note being written or reset the
     * zoom). It comes before useFocusOnArrival: effects run in order, and a reset after the focus would
     * undo a spotlight the panel opened with. (It only runs after render, when `pop` below exists.) */
    useOnPlaceChange(`${p.gameId ?? ''}:${p.locationId}`, () => {
        layer.setManualLayerId(arrive(p.viewing?.layerId) ?? takeReturnLayer(p.followMemo));
        pop.closeAll();
        v.resetForNewPlace(p.viewing !== undefined);
        followOnOpening(p, camera);
    });
    useMirrorFollow(p, v.hudState.follow, camera);
    const routing = useMapRouting(p, { activeLayer, playerLayer, localAssetsRev, v, el });
    useArrivals(p, layer, v, routing);
    const pins = useVisiblePins(p, activeLayer, v);
    const pinName = usePinNamer(p);
    const pop = useMapPopovers({
        ...p,
        view: v.view3d,
        playerLayer,
        tilted: v.isTiltedOrRotated,
        viewBox: p.mapConfig.viewBox,
        viewportElRef: el.viewport,
        stageCenterPoint: camera.stageCenterPoint,
        nudgeHighlight: pins.nudgeHighlight,
        destination: pins.destination,
    });
    useStageGestures(v, pop, el);

    const routeDest = routeDestination(p.activeTrail?.trail ?? null);
    /* Tapping the banner centres the map on the destination; for a nudge, reopens its hint card. */
    const centerOnRouteDestination = () => {
        if (routeDest) {
            const at = waypointFocus(routeDest, p.mapConfig.layers, activeLayer, routing.nav);
            v.centerCameraOnWorld(at, BANNER_FOCUS_ZOOM);
        } else if (p.activeTrail?.trail?.nudgeOnly) {
            pop.showSpotHint(p.getSpotHint(pins.destination()));
        }
    };
    const baseMap = useFloorPicture(p, v, layer);
    const parts = { p, activeLayer, playerLayer, v, pins, pop, el, baseMap };
    const zoomKeys = useZoomKeysA11y();
    const floorTags = useFloorTags(p, { layer, routing, v, pins });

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
                <MapViewport {...parts} floorTags={floorTags} />
                <MapBottomBar
                    {...parts}
                    onShowOwn={clearFloor}
                    bannerLabel={bannerLabelFor(p, pinName)}
                    wayfinding={routeDest !== null}
                    onCenter={centerOnRouteDestination}
                    navProblem={routing.navProblem}
                />
            </div>
        </div>
    );
}
