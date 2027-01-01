import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { goalPinVisible, type MapLayer, type MapTrail } from '@mabelguide/sdk';
import { floorDrawingUrl } from '../session/floorDrawingUrl.js';
import {
    spotlightFocus,
    trailDestination,
    waypointFocus,
    type FocusPoint,
} from '../map/map-focus.js';
import { planKind, type PlanKind } from '../map/plan-lines.js';
import { playerPointOn } from '../map/playerPoint.js';
import { modePicked, modeShown, modesFor } from '../map/map-mode.js';
import { ordinaryRoom } from '../map/zoomPresets.js';
import type { NavMap } from '../nav/navMap.js';
import type { Camera3DAngles, MapView3D } from '../map/map-projection.js';
import type { MapPanelProps } from '../map/map-types.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import { useLatest } from './useLatest.js';
import { useMapCamera, type MapCamera } from './useMapCamera.js';
import { useCentreOnWorld } from './useCentreOnWorld.js';
import { useVectorFloorplan, type VectorFloorplanResult } from './useVectorFloorplan.js';

const TOP_DOWN: Camera3DAngles = { yawDeg: 0, pitchDeg: 90 };
/* Below these the view counts as turned or tilted (pins then project through the 3D camera). */
const TURNED_YAW_DEG = 0.6;
const TILTED_PITCH_DEG = 89.2;
/* How close the camera zooms in on a focus target. */
const SPOTLIGHT_ZOOM = 2.1;
const TRAIL_ZOOM = 1.9;
const NUDGE_ZOOM = 1.65;

export type MapViewOptions = Pick<
    MapPanelProps,
    | 'mapConfig'
    | 'gameId'
    | 'registryBaseUrl'
    | 'localMapLayers'
    | 'localMeshes'
    | 'mapOptions'
    | 'placeViewBox'
    | 'positionRef'
> & {
    activeLayer: MapLayer;
    /** the floor shown is the one the player is on, not another floor or another place's */
    playerHere: boolean;
    setManualLayerId: (id: string | null) => void;
    localAssetsRev: string;
    localImageExt: 'webp' | 'png';
    stageElRef: React.RefObject<HTMLDivElement | null>;
    viewportElRef: React.RefObject<HTMLDivElement | null>;
};

/** Which base layers this floor has, and the URLs they load from. */
export function baseLayerFor(o: MapViewOptions, plan: PlanKind = 'lines') {
    const { activeLayer: layer, gameId } = o;
    const hasRenderedLayer = Boolean(gameId && o.localMapLayers?.has(layer.id));
    const hasMeshLayer = Boolean(gameId && o.localMeshes?.has(layer.id));
    /* A textured view: a pre-rendered image, or a mesh drawn from above */
    const hasTexturedView = hasRenderedLayer || hasMeshLayer;
    const modes = modesFor(hasTexturedView, plan);
    const mode = modeShown(modes, modePicked(o.mapOptions, layer.opensAs));
    const rev = o.localAssetsRev ? `?r=${o.localAssetsRev}` : '';
    const svgUrl = floorDrawingUrl(o.registryBaseUrl, layer.svg);
    return {
        /* MAP-32: a drawing the PC built carries the build's revision, as its render does, so a
         * rebuild while the Map is open is fetched again rather than kept from before */
        rawSvgUrl:
            gameId && svgUrl.startsWith(`/local-assets/${gameId}/`) ? `${svgUrl}${rev}` : svgUrl,
        renderedMapUrl: hasRenderedLayer
            ? `/local-assets/${gameId}/maps/${layer.id}.${o.localImageExt}${rev}`
            : null,
        hasMeshLayer,
        /* painted from an angle: always top-down (MAP-547) */
        hasCamera: layer.camera !== undefined,
        hasTexturedView,
        modes,
        mode,
        showRendered3d: mode !== 'outline',
    };
}

/**
 * The base layers once the floor's plan fetch has a result: the plan loading keeps the modes (and
 * the player's pick), the plan known missing leaves Render alone (MAP-243).
 */
export const baseLayerWithPlan = (
    o: MapViewOptions,
    fetched: Pick<VectorFloorplanResult, 'plan' | 'settled'>,
) => baseLayerFor(o, planKind(fetched.plan, fetched.settled));

export const isTurnedOrTilted = (a: Camera3DAngles): boolean =>
    Math.abs(a.yawDeg % 360) > TURNED_YAW_DEG || a.pitchDeg < TILTED_PITCH_DEG;

/* The angles a floor is arrived at with: a floor without a mesh is flat, and one painted from an
 * angle (`camera`) is also unturned (MAP-547). `undefined` when they stay as they are. */
function anglesOnArrival(
    now: Camera3DAngles,
    hasCamera: boolean,
    hasMeshLayer: boolean,
): Camera3DAngles | undefined {
    const yawDeg = hasCamera ? 0 : now.yawDeg;
    const pitchDeg = hasMeshLayer ? now.pitchDeg : 90;
    const flatter = !hasMeshLayer && now.pitchDeg < 90;
    return yawDeg !== now.yawDeg || flatter ? { yawDeg, pitchDeg } : undefined;
}

/** Tells the camera how large the floor's rooms are and where the player is on it: what the Map
 * opens and steps by (MAP-633, MAP-43). */
function useCameraRooms(
    o: Pick<MapViewOptions, 'activeLayer' | 'positionRef' | 'playerHere'>,
    camera: MapCamera,
    { fetched, view3d }: { fetched: VectorFloorplanResult; view3d: MapView3D },
): void {
    const { plan, settled } = fetched;
    const ordinary = useMemo(() => ordinaryRoom(plan, o.activeLayer), [plan, o.activeLayer]);
    camera.floor = o.activeLayer.id;
    camera.ordinaryRoom = ordinary;
    camera.drawingRead = settled;
    camera.playerPoint = () => (o.playerHere ? playerPointOn(view3d, o.positionRef.current) : null);
    /* the zoom button's steps, and how close the map goes, are the floor's */
    useEffect(() => camera.keepWithinFloor(), [camera, ordinary, settled, o.activeLayer.id]);
}

/** The height the 3D view turns around: the mesh's centre once loaded, else the floor's middle. */
const pivotYFor = (meshCenterY: number | null, layer: MapLayer): number =>
    meshCenterY ?? (layer.yRange ? 0.5 * (layer.yRange[0] + layer.yRange[1]) : 0);

/**
 * How the map is viewed: the camera (pan, zoom, follow), the 3D angles, which base layer draws
 * (mesh, pre-rendered image, vector or raw SVG) and the projection pins use.
 */
export function useMapView(o: MapViewOptions) {
    const { activeLayer, mapConfig, mapOptions } = o;
    const [vbW, vbH] = mapConfig.viewBox;
    const [angles3d, setAngles3d] = useState<Camera3DAngles>(TOP_DOWN);
    const angles3dRef = useRef<Camera3DAngles>(angles3d);
    angles3dRef.current = angles3d;
    const { camera, hudState } = useMapCamera({
        stageElRef: o.stageElRef,
        viewportElRef: o.viewportElRef,
        vbW,
        vbH,
        onResetAngles: () => setAngles3d(TOP_DOWN),
    });
    /* The gesture handlers take these as refs; the camera's methods never change identity. */
    const [recomputeStageGeometryRef] = useState(() => ({
        current: camera.recomputeStageGeometry,
    }));
    const [zoomAroundPointRef] = useState(() => ({ current: camera.zoomByHand }));
    const [meshCenterY, setMeshCenterY] = useState<number | null>(null);
    const urls = baseLayerFor(o);
    const { hasMeshLayer, hasCamera } = urls;
    const gesturesEnabledRef = useRef<boolean>(false);
    gesturesEnabledRef.current = mapOptions.enable3dGestures !== false && !hasCamera;
    const hasMeshRef = useRef<boolean>(false);
    hasMeshRef.current = hasMeshLayer;
    /* A new floor drops the mesh pivot and takes the angles it can show (anglesOnArrival). */
    useEffect(() => {
        setMeshCenterY(null);
        const next = anglesOnArrival(angles3dRef.current, hasCamera, hasMeshLayer);
        if (next) {
            angles3dRef.current = next;
            setAngles3d(next);
        }
    }, [activeLayer.id, hasCamera, hasMeshLayer]);

    const isTiltedOrRotated = isTurnedOrTilted(angles3d);
    const pivotY = pivotYFor(meshCenterY, activeLayer);
    const pivotYRef = useLatest(pivotY);
    const fetched = useVectorFloorplan(urls.rawSvgUrl);
    const { plan: vectorFloorplan, roomPolygons, settled: floorplanSettled } = fetched;

    /* the modes wait for the plan: Outline and Hybrid draw it (MAP-218) */
    const base = baseLayerWithPlan(o, fetched);

    const view3d = useMemo(
        () => ({ layer: activeLayer, vbW, vbH, angles: angles3d, pivotY }),
        [activeLayer, vbW, vbH, angles3d, pivotY],
    );

    useCameraRooms(o, camera, { fetched, view3d });

    const centerCameraOnWorld = useCentreOnWorld({
        activeLayer,
        vb: [vbW, vbH],
        placeViewBox: o.placeViewBox,
        setManualLayerId: o.setManualLayerId,
        camera,
        angles3dRef,
        pivotYRef,
    });

    /** A new place: top-down, no mesh pivot, zoomed out unless following the player. A place
     * visited (`visiting`) is never followed: Follow centres on the player, who is not in it. */
    const resetForNewPlace = (visiting = false) => {
        setMeshCenterY(null);
        setAngles3d(TOP_DOWN);
        if (visiting) camera.camRef.current.follow = false;
        camera.openPlace();
    };

    return {
        camera,
        hudState,
        angles3d,
        setAngles3d,
        angles3dRef,
        pivotYRef,
        gesturesEnabledRef,
        hasMeshRef,
        recomputeStageGeometryRef,
        zoomAroundPointRef,
        setMeshCenterY,
        view3d,
        isTiltedOrRotated,
        base,
        vectorFloorplan,
        floorplanSettled,
        roomPolygons,
        centerCameraOnWorld,
        resetForNewPlace,
    };
}

/** The camera follows a new spotlight or trail (their seq), reading everything else as it is now. */
export function useFocusOnArrival(
    opts: Pick<MapPanelProps, 'customPinsForLocation' | 'spotlight' | 'activeTrail'> & {
        activeLayer: MapLayer;
        layers: readonly MapLayer[];
        centerCameraOnWorld: (focus: FocusPoint, minZoom: number) => void;
        /** a route that goes up or down floors stays on the player's floor (MAP-13) */
        routeChangesFloor: (trail: MapTrail) => boolean;
        /** the place's walk graphs, to find a stop's floor */
        nav: NavMap | null;
    },
) {
    const focusRef = useLatest(opts);
    const { spotlight, activeTrail } = opts;
    const nextGoal = useSpoilers().scope.nextGoal;
    const goalRef = useLatest(nextGoal);

    /* Centre on a spotlight from another screen when it arrives */
    useEffect(() => {
        const { activeLayer, layers, customPinsForLocation, centerCameraOnWorld, spotlight } =
            focusRef.current;
        const focus = spotlight?.target
            ? spotlightFocus(spotlight.target, activeLayer, layers, {
                  customPins: customPinsForLocation,
                  held: lm => !goalPinVisible(lm, goalRef.current),
              })
            : null;
        if (focus) centerCameraOnWorld(focus, SPOTLIGHT_ZOOM);
    }, [spotlight?.seq, focusRef, goalRef]);

    /* Centre on the destination of a route or nudge this screen asked for; one another screen set
     * leaves the floor and the camera here alone (MAP-602) */
    useEffect(() => {
        const { activeLayer, layers, centerCameraOnWorld, activeTrail, nav } = focusRef.current;
        const trail = activeTrail?.trail ?? null;
        const dest = trailDestination(trail);
        if (!trail || !dest || activeTrail?.fromAnotherScreen) return;
        const focus = waypointFocus(dest, layers, activeLayer, nav);
        /* the route's first stretch and its "Up to" tag are on this floor */
        const elsewhere = focus.layer.id !== activeLayer.id;
        if (elsewhere && !trail.nudgeOnly && focusRef.current.routeChangesFloor(trail)) return;
        centerCameraOnWorld(focus, trail.nudgeOnly ? NUDGE_ZOOM : TRAIL_ZOOM);
    }, [activeTrail?.seq, focusRef]);
}
