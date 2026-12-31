import { useEffect, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { MAX_ZOOM, MIN_ZOOM, isWholeMap } from './mapZoomGestures.js';
import type { Camera } from './useMapGestures.js';
import { GroundStandIn, groundDrawn } from './groundStandIn.js';
import {
    clampPanTo,
    fitMap,
    measureBars,
    middleAt,
    settleOut,
    watchBars,
    type Pan,
    type StageGeometry,
} from './mapRoom.js';

/*
 * The map camera: zoom and pan of the map viewport inside the stage, kept in refs and applied
 * straight to the DOM (no re-render per frame), with the zoom readout and follow flag mirrored
 * into state for the toolbar.
 */

export interface HudState {
    zoomPct: number;
    follow: boolean;
    /** moved from the middle of its room: Reset view is offered at the opening zoom too */
    offMiddle: boolean;
}

/* a map dragged back to the middle by hand lands within a few px of it */
const OFF_MIDDLE_PX = 4;

/* Follow zooms in to at least this, so the player isn't a dot on the whole map. */
const FOLLOW_ZOOM = 2.15;
const FOLLOW_MIN_ZOOM = 1.8;
const RESIZE_SETTLE_MS = 120;

/* until the stage is measured */
const UNMEASURED = { stW: 360, stH: 342, headH: 0, barH: 0, toolsH: 0, footH: 0, clearW: 360 };

/**
 * One per map panel, created once: its methods keep their identity for the panel's lifetime, so
 * handlers registered once (gestures, resize) and effects can hold them safely. The viewBox and
 * the reset callback are refreshed every render.
 */
export class MapCamera {
    readonly geomRef: { current: StageGeometry } = {
        current: { ...UNMEASURED, ...fitMap(UNMEASURED, UNMEASURED.stW / UNMEASURED.stH) },
    };
    readonly camRef: { current: Camera } = {
        current: {
            zoom: MIN_ZOOM,
            ...middleAt(this.geomRef.current, MIN_ZOOM),
            follow: false,
        },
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

    private readonly frameListeners = new Set<() => void>();

    /** Told after every change of the camera's zoom or pan; answers how to stop being told. */
    onFrame = (listener: () => void): (() => void) => {
        this.frameListeners.add(listener);
        return () => {
            this.frameListeners.delete(listener);
        };
    };

    /** The zoom, and the part of the floor on the screen in the floor's viewBox units (MAP-608). */
    screenView = (): {
        zoom: number;
        cssPixelsPerUnit: number;
        view: { x: number; y: number; width: number; height: number };
    } => {
        const { stW, stH, vpW, vpH } = this.geomRef.current;
        const c = this.camRef.current;
        const perUnitX = (vpW * c.zoom) / this.vbW;
        const perUnitY = (vpH * c.zoom) / this.vbH;
        return {
            zoom: c.zoom,
            cssPixelsPerUnit: perUnitX,
            view: {
                x: -c.panX / perUnitX,
                y: -c.panY / perUnitY,
                width: stW / perUnitX,
                height: stH / perUnitY,
            },
        };
    };

    syncHudState = (): void => {
        const c = this.camRef.current;
        const zoomPct = Math.round(c.zoom * 100);
        const middle = middleAt(this.geomRef.current, c.zoom);
        const offMiddle = Math.hypot(c.panX - middle.panX, c.panY - middle.panY) > OFF_MIDDLE_PX;
        this.setHud(prev =>
            prev.zoomPct === zoomPct && prev.follow === c.follow && prev.offMiddle === offMiddle
                ? prev
                : { zoomPct, follow: c.follow, offMiddle },
        );
    };

    /** the pan the map may have at `zoom`; one lower than now takes it back toward the middle */
    clampPan = (zoom: number, panX: number, panY: number): Pan => {
        const geom = this.geomRef.current;
        const kept = clampPanTo(geom, zoom, panX, panY);
        return settleOut(geom, { from: this.camRef.current.zoom, to: zoom }, kept);
    };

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
        for (const listener of this.frameListeners) listener();
    };

    private showWhole(): void {
        const { panX, panY } = middleAt(this.geomRef.current, MIN_ZOOM);
        this.setPan(MIN_ZOOM, panX, panY);
    }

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
        const before = this.geomRef.current;
        const room = { stW, stH, ...measureBars(stage, { stW, stH }) };
        const now = { ...room, ...fitMap(room, vbW / vbH) };
        this.geomRef.current = now;
        /* what was in the middle stays there when the stage or a bar changes size */
        const c = this.camRef.current;
        const was = middleAt(before, c.zoom);
        const is = middleAt(now, c.zoom);
        this.setPan(
            c.zoom,
            is.panX + (c.panX - was.panX) * (now.vpW / before.vpW),
            is.panY + (c.panY - was.panY) * (now.vpH / before.vpH),
        );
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
            if (isWholeMap(nextZoom)) c.follow = false;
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

    /* the whole map has every point on the screen: it is shown in the middle, not pushed aside */
    private centerAt(u: number, v: number, zoom: number): void {
        this.recomputeStageGeometry();
        const { stW, stH, vpW, vpH } = this.geomRef.current;
        this.camRef.current.follow = false;
        if (isWholeMap(zoom)) {
            this.showWhole();
        } else {
            const pxX = (u / this.vbW) * vpW;
            const pxY = (v / this.vbH) * vpH;
            this.setPan(zoom, stW * 0.5 - pxX * zoom, stH * 0.5 - pxY * zoom);
        }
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
        this.showWhole();
        this.applyCameraDom();
        this.syncHudState();
    };

    resetView = (): void => {
        this.camRef.current.follow = false;
        this.showWhole();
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
    const [hudState, setHudState] = useState<HudState>({
        zoomPct: 100,
        follow: false,
        offMiddle: false,
    });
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
        const unwatch = stage ? watchBars(stage, camera.recomputeStageGeometry) : null;
        return () => {
            window.removeEventListener('resize', onWinResize);
            window.removeEventListener('orientationchange', onWinResize);
            unwatch?.();
        };
    }, [camera, stageElRef, vbW, vbH]);

    return { camera, hudState };
}
