import { useMemo, useState } from 'react';
import { evaluate, type MapLayer, type MapTrail, type NavLink } from '@mabelguide/sdk';
import type { MapPanelProps } from '../map/map-types.js';
import type { FloorChange } from '../nav/navMap.js';
import { routeStops, routeThrough } from '../nav/routeThrough.js';
import { useMapAnimation } from './useMapAnimation.js';
import { useNavMap } from './useNavMap.js';
import { floorsNamedAsButtons } from '../map/floor-names.js';
import { playerWorldOn } from '../map/room-units.js';
import type { useMapView } from './useMapView.js';

/** The DOM nodes the camera and the per-frame animation write to directly. */
export interface MapElements {
    stage: { current: HTMLDivElement | null };
    viewport: { current: HTMLDivElement | null };
    playerPin: { current: HTMLDivElement | null };
    walkedLine: { current: SVGPolylineElement | null };
    routePath: { current: SVGPathElement | null };
    routeCasing: { current: SVGPathElement | null };
    wayfindArrow: { current: SVGSVGElement | null };
    wayfindDist: { current: HTMLSpanElement | null };
}

/**
 * The place's walk graphs and the per-frame drawing over the map: the player pin, walked trail,
 * AI route and wayfinding compass; and where the route changes floor, for the panel to mark.
 */
export function useMapRouting(
    p: Pick<
        MapPanelProps,
        | 'gameId'
        | 'gameState'
        | 'localNavs'
        | 'mapConfig'
        | 'mapOptions'
        | 'activeTrail'
        | 'unitsPerMeter'
        | 'positionRef'
        | 'trailRef'
        | 'place'
    >,
    {
        activeLayer,
        playerLayer,
        localAssetsRev,
        v,
        el,
    }: {
        activeLayer: MapLayer;
        playerLayer: MapLayer;
        localAssetsRev: string;
        v: ReturnType<typeof useMapView>;
        el: MapElements;
    },
) {
    const { gameState, mapConfig } = p;
    /* the route's tags, its readout and the walk-data banner name floors as the buttons do */
    const floors = useMemo(
        () => floorsNamedAsButtons(mapConfig.layers, p.place.title),
        [mapConfig.layers, p.place.title],
    );
    const navFloors = useMemo(
        () => floors.filter(l => p.localNavs?.has(l.id)),
        [floors, p.localNavs],
    );
    const { nav, problem, retry } = useNavMap(p.gameId, navFloors, localAssetsRev);
    const [floorChanges, setFloorChanges] = useState<FloorChange[]>([]);
    /* a link's condition (a key) must definitely hold; unknown counts as not yet */
    const canPass = (l: NavLink) =>
        !l.requires || (gameState !== null && evaluate(l.requires, gameState) === 'met');
    useMapAnimation({
        nav,
        canPass,
        playerLayer,
        onFloorChanges: setFloorChanges,
        layer: activeLayer,
        layers: floors,
        vbW: mapConfig.viewBox[0],
        vbH: mapConfig.viewBox[1],
        showWalkedTrail: p.mapOptions.showWalkedTrail,
        trail: p.activeTrail?.trail ?? null,
        gameId: p.gameId,
        unitsPerMeter: p.unitsPerMeter,
        positionRef: p.positionRef,
        trailRef: p.trailRef,
        angles3dRef: v.angles3dRef,
        pivotYRef: v.pivotYRef,
        camRef: v.camera.camRef,
        geomRef: v.camera.geomRef,
        stageElRef: el.stage,
        pinElRef: el.playerPin,
        walkedLineRef: el.walkedLine,
        aiRoutePathRef: el.routePath,
        aiRouteCasingRef: el.routeCasing,
        wayfindArrowRef: el.wayfindArrow,
        wayfindDistRef: el.wayfindDist,
        clampPan: v.camera.clampPan,
        applyCameraDom: v.camera.applyCameraDom,
    });
    /* whether the route from where the player is now really goes up or down a floor */
    const routeChangesFloor = (trail: MapTrail): boolean => {
        const pos = playerWorldOn(playerLayer, p.positionRef.current);
        if (!nav || !pos) return false;
        const at = [pos.x, pos.y, pos.z] as const;
        const stops = routeStops(trail, at, { nav, layers: floors, player: playerLayer });
        return (routeThrough(nav, canPass, stops)?.floorChanges.length ?? 0) > 0;
    };
    const navProblem = problem && { ...problem, retry: problem.retryable ? retry : null };
    return { nav, canPass, navProblem, floorChanges, routeChangesFloor };
}
