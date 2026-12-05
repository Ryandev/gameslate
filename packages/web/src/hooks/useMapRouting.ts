import { evaluate, type MapLayer, type NavLink } from '@gameslate/sdk';
import type { MapPanelProps } from '../map-types.js';
import { useMapAnimation } from './useMapAnimation.js';
import { useNavMap } from './useNavMap.js';
import type { useMapView } from './useMapView.js';

/** The DOM nodes the camera and the per-frame animation write to directly. */
export interface MapElements {
    stage: { current: HTMLDivElement | null };
    viewport: { current: HTMLDivElement | null };
    playerPin: { current: HTMLDivElement | null };
    walkedLine: { current: SVGPolylineElement | null };
    routePath: { current: SVGPathElement | null };
    wayfindArrow: { current: SVGSVGElement | null };
    wayfindDist: { current: HTMLSpanElement | null };
}

/**
 * The floor's walk graph and the per-frame drawing over the map: the player pin, walked trail,
 * AI route and wayfinding compass.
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
    >,
    {
        activeLayer,
        localAssetsRev,
        v,
        el,
    }: {
        activeLayer: MapLayer;
        localAssetsRev: string;
        v: ReturnType<typeof useMapView>;
        el: MapElements;
    },
) {
    const { gameState, mapConfig } = p;
    const nav = useNavMap(
        p.gameId,
        activeLayer.id,
        Boolean(p.localNavs?.has(activeLayer.id)),
        localAssetsRev,
    );
    /* a link's condition (a key) must definitely hold; unknown counts as not yet */
    const canPass = (l: NavLink) =>
        !l.requires || (gameState !== null && evaluate(l.requires, gameState) === 'met');
    useMapAnimation({
        nav,
        canPass,
        layer: activeLayer,
        layers: mapConfig.layers,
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
        wayfindArrowRef: el.wayfindArrow,
        wayfindDistRef: el.wayfindDist,
        clampPan: v.camera.clampPan,
        applyCameraDom: v.camera.applyCameraDom,
    });
    return { nav, canPass };
}
