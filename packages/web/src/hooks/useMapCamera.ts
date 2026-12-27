import { useEffect, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { MAX_ZOOM, MIN_ZOOM, PAN_MIN_ZOOM } from './mapZoomGestures.js';
import type { Camera } from './useMapGestures.js';
import { GroundStandIn, groundDrawn } from './groundStandIn.js';

/*
 * The map camera: zoom and pan of the map viewport inside the stage, kept in refs and applied
 * straight to the DOM (no re-render per frame), with the zoom readout and follow flag mirrored
 * into state for the toolbar.
 */

/** Stage size, and the map viewport's size at zoom 1 (the viewBox fitted into the stage). */
export interface StageGeometry {
    stW: number;
    stH: number;
    vpW: number;
    vpH: number;
    /** how far down the stage the Map's top bar reaches: a zoomed map scrolls clear of it (MAP-542) */
    barH: number;
}

export interface HudState {
    zoomPct: number;
    follow: boolean;
}

/* Follow zooms in to at least this, so the player isn't a dot on the whole map. */
const FOLLOW_ZOOM = 2.15;
const FOLLOW_MIN_ZOOM = 1.8;
const RESIZE_SETTLE_MS = 120;

/* Room under the top bar for half a floor sign's tap square, for one at the map's very edge. */
const BAR_CLEAR_PX = 12;

/* The zoom from which the map can be pulled all the way clear of the bar. */
const BAR_CLEAR_ZOOM = 1.2;

/* How far down a zoomed map's top edge may be pulled: clear of the top bar. The room comes evenly
 * from the zoom a drag starts at, so a map pulled down doesn't jump back as it is zoomed out. A map
 * shorter than the stage whose edge is clear of the bar already stays in the middle. */
function lowestTop(geom: StageGeometry, zoom: number, middle: number): number {
    if (geom.barH <= 0) return middle;
    const room = Math.max(0, geom.barH + BAR_CLEAR_PX - middle);
    const share = (zoom - PAN_MIN_ZOOM) / (BAR_CLEAR_ZOOM - PAN_MIN_ZOOM);
    return middle + room * Math.max(0, Math.min(1, share));
}

/** Keeps the zoomed map covering the stage, but for the top bar's room, which its top edge may be
 * pulled clear of (MAP-542); a map smaller than the stage is centred instead. */
export function clampPanTo(
    geom: StageGeometry,
    zoom: number,
    panX: number,
    panY: number,
): { panX: number; panY: number } {
    const scaledW = geom.vpW * zoom;
    const scaledH = geom.vpH * zoom;
    const middle = Math.max(0, (geom.stH - scaledH) * 0.5);
    /* the highest its top edge goes: its foot at the stage's, or the middle for a shorter map */
    const highest = Math.min(middle, geom.stH - scaledH);
    return {
        panX:
            scaledW <= geom.stW + 0.5
                ? (geom.stW - scaledW) * 0.5
                : Math.max(geom.stW - scaledW, Math.min(0, panX)),
        panY: Math.max(highest, Math.min(lowestTop(geom, zoom, middle), panY)),
    };
}

/**
 * One per map panel, created once: its methods keep their identity for the panel's lifetime, so
 * handlers registered once (gestures, resize) and effects can hold them safely. The viewBox and
 * the reset callback are refreshed every render.
 */
export class MapCamera {
    readonly geomRef: { current: StageGeometry } = {
        current: { stW: 360, stH: 342, vpW: 360, vpH: 342, barH: 0 },
    };
    readonly camRef: { current: Camera } = {
        current: { zoom: 1, panX: 0, panY: 0, follow: false },
    };
    /** the far end of a tapped way, kept in view once the floor it is on is shown (MAP-315) */
    arrival: { layerId: string; x: number; z: number } | null = null;
    vbW = 1;
    vbH = 1;
    onResetAngles: () => void = () => undefined;

    constructor(
        private readonly stageElRef: MutableRefObject<HTMLDivElement | null>,
        private readonly viewportElRef: MutableRefObject<HTMLDivElement | null>,
        private readonly setHud: Dispatch<SetStateAction<HudState>>,
    ) {}

    /** the ground's stand-in while the sharp picture is drawn again at a new size (MAP-564) */
    readonly standIn = new GroundStandIn({
        sharp: () => groundDrawn(this.viewportElRef.current),
        size: () => this.geomRef.current,
        pixelRatio: () => window.devicePixelRatio || 1,
        later: (run, ms) => window.setTimeout(run, ms),
        cancel: handle => window.clearTimeout(Number(handle)),
    });

    syncHudState = (): void => {
        const c = this.camRef.current;
        const zoomPct = Math.round(c.zoom * 100);
        this.setHud(prev =>
            prev.zoomPct === zoomPct && prev.follow === c.follow
                ? prev
                : { zoomPct, follow: c.follow },
        );
    };

    clampPan = (zoom: number, panX: number, panY: number) =>
        clampPanTo(this.geomRef.current, zoom, panX, panY);

    /* Sized in true zoomed CSS pixels rather than scale(zoom), so WebKit/Blink never upscale a 1×
     * cached GPU bitmap: every vector line and label stays sharp. */
    applyCameraDom = (): void => {
        const vp = this.viewportElRef.current;
        if (!vp) return;
        const { vpW, vpH } = this.geomRef.current;
        const c = this.camRef.current;
        vp.style.width = `${(vpW * c.zoom).toFixed(1)}px`;
        vp.style.height = `${(vpH * c.zoom).toFixed(1)}px`;
        vp.style.left = `${c.panX.toFixed(1)}px`;
        vp.style.top = `${c.panY.toFixed(1)}px`;
        this.standIn.note(vp, c.zoom);
    };

    private setPan(zoom: number, panX: number, panY: number): void {
        const c = this.camRef.current;
        const clamped = this.clampPan(zoom, panX, panY);
        c.zoom = zoom;
        c.panX = clamped.panX;
        c.panY = clamped.panY;
    }

    recomputeStageGeometry = (): void => {
        const stage = this.stageElRef.current;
        if (!stage) return;
        const { vbW, vbH } = this;
        const stW = stage.clientWidth || 360;
        const stH = stage.clientHeight || Math.round((stW * vbH) / vbW);
        const aspect = vbW / vbH;
        const vpW = Math.min(stW, stH * aspect);
        const bar = stage.querySelector<HTMLElement>('.map-bar-top');
        const barH = bar ? bar.offsetTop + bar.offsetHeight : 0;
        this.geomRef.current = { stW, stH, vpW, vpH: vpW / aspect, barH };
        const c = this.camRef.current;
        this.setPan(c.zoom, c.panX, c.panY);
        this.applyCameraDom();
    };

    /** Zoom keeping the map point under (clientX, clientY), or the stage centre, in place. */
    zoomAroundPoint = (nextZoomRaw: number, clientX?: number, clientY?: number): void => {
        const stage = this.stageElRef.current;
        const c = this.camRef.current;
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw));
        if (!stage) {
            c.zoom = nextZoom;
        } else {
            this.recomputeStageGeometry();
            const rect = stage.getBoundingClientRect();
            const focalX = clientX !== undefined ? clientX - rect.left : rect.width * 0.5;
            const focalY = clientY !== undefined ? clientY - rect.top : rect.height * 0.5;
            const mapX = (focalX - c.panX) / c.zoom;
            const mapY = (focalY - c.panY) / c.zoom;
            this.setPan(nextZoom, focalX - mapX * nextZoom, focalY - mapY * nextZoom);
            if (nextZoom <= 1.001) c.follow = false;
        }
        this.applyCameraDom();
        this.syncHudState();
    };

    toggleFollow = (): void => {
        const c = this.camRef.current;
        c.follow = !c.follow;
        if (c.follow && c.zoom < FOLLOW_MIN_ZOOM) c.zoom = FOLLOW_ZOOM;
        this.setPan(c.zoom, c.panX, c.panY);
        this.applyCameraDom();
        this.syncHudState();
    };

    /** Centre on a viewBox point, zooming in to at least minZoom; ends follow mode. */
    centerOnMapPoint = (u: number, v: number, minZoom: number): void => {
        this.centerAt(u, v, Math.max(this.camRef.current.zoom, minZoom));
    };

    /** Centre on a map point at exactly this zoom (within what the map zooms), lower or higher. */
    centerOnMapPointAtZoom = (u: number, v: number, zoom: number): void => {
        this.centerAt(u, v, Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom)));
    };

    private centerAt(u: number, v: number, zoom: number): void {
        this.recomputeStageGeometry();
        const { stW, stH, vpW, vpH } = this.geomRef.current;
        const c = this.camRef.current;
        c.follow = false;
        const pxX = (u / this.vbW) * vpW;
        const pxY = (v / this.vbH) * vpH;
        this.setPan(zoom, stW * 0.5 - pxX * zoom, stH * 0.5 - pxY * zoom);
        this.applyCameraDom();
        this.syncHudState();
    }

    /** Whether a viewBox point is on the screen, at least `margin` px in from every edge. */
    isMapPointOnScreen = (u: number, v: number, margin: number): boolean => {
        this.recomputeStageGeometry();
        const { stW, stH, vpW, vpH } = this.geomRef.current;
        const c = this.camRef.current;
        const x = (u / this.vbW) * vpW * c.zoom + c.panX;
        const y = (v / this.vbH) * vpH * c.zoom + c.panY;
        return x >= margin && x <= stW - margin && y >= margin && y <= stH - margin;
    };

    /** The viewBox point at the centre of the stage. */
    stageCenterPoint = (): { u: number; v: number } => {
        this.recomputeStageGeometry();
        const { stW, stH, vpW, vpH } = this.geomRef.current;
        const c = this.camRef.current;
        return {
            u: ((stW * 0.5 - c.panX) / c.zoom / Math.max(1, vpW)) * this.vbW,
            v: ((stH * 0.5 - c.panY) / c.zoom / Math.max(1, vpH)) * this.vbH,
        };
    };

    /** Back to the whole map at zoom 1, unless following the player. */
    zoomOutUnlessFollowing = (): void => {
        if (this.camRef.current.follow) return;
        this.setPan(1, 0, 0);
        this.applyCameraDom();
        this.syncHudState();
    };

    resetView = (): void => {
        this.camRef.current.follow = false;
        this.setPan(1, 0, 0);
        this.onResetAngles();
        this.applyCameraDom();
        this.syncHudState();
    };
}

export function useMapCamera(opts: {
    stageElRef: MutableRefObject<HTMLDivElement | null>;
    viewportElRef: MutableRefObject<HTMLDivElement | null>;
    vbW: number;
    vbH: number;
    /** "Reset view" also flattens the 3D camera. */
    onResetAngles: () => void;
}): { camera: MapCamera; hudState: HudState } {
    const { stageElRef, viewportElRef, vbW, vbH } = opts;
    const [hudState, setHudState] = useState<HudState>({ zoomPct: 100, follow: false });
    const [camera] = useState(() => new MapCamera(stageElRef, viewportElRef, setHudState));
    camera.vbW = vbW;
    camera.vbH = vbH;
    camera.onResetAngles = opts.onResetAngles;

    /* the stand-in's pending wait goes with the panel (MAP-564) */
    useEffect(() => {
        camera.standIn.start();
        return () => camera.standIn.dispose();
    }, [camera]);

    /* Re-measure on resize/rotation (again once the layout settles) and when the stage resizes. */
    useEffect(() => {
        camera.recomputeStageGeometry();
        const stage = stageElRef.current;
        const onWinResize = () => {
            camera.recomputeStageGeometry();
            window.setTimeout(camera.recomputeStageGeometry, RESIZE_SETTLE_MS);
        };
        window.addEventListener('resize', onWinResize);
        window.addEventListener('orientationchange', onWinResize);
        const ro =
            stage && typeof ResizeObserver !== 'undefined'
                ? new ResizeObserver(() => camera.recomputeStageGeometry())
                : null;
        const bar = stage?.querySelector('.map-bar-top');
        if (ro && stage) ro.observe(stage);
        if (ro && bar) ro.observe(bar);
        return () => {
            window.removeEventListener('resize', onWinResize);
            window.removeEventListener('orientationchange', onWinResize);
            ro?.disconnect();
        };
    }, [camera, stageElRef, vbW, vbH]);

    return { camera, hudState };
}
