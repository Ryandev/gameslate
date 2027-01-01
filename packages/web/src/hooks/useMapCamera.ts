import { useEffect, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { MIN_ZOOM, isWholeMap } from './mapZoomGestures.js';
import type { Camera } from './useMapGestures.js';
import {
    FOLLOW_ZOOM,
    closestZoom,
    nextPreset,
    openingZoom,
    stepAt,
    zoomPresets,
    type MapPoint,
    type PageRoom,
} from '../map/zoomPresets.js';
import { FIRST_HUD, sameHud, type HudState } from './hudState.js';
import { GroundStandIn, groundDrawn } from './groundStandIn.js';
import {
    clampPanTo,
    fitMap,
    isAnotherPage,
    measureBars,
    middleAt,
    pageRoomOf,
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

/* a map dragged back to the middle by hand lands within a few px of it */
const OFF_MIDDLE_PX = 4;

/* Follow zooms in to what the floor opens at, or FOLLOW_ZOOM on one that opens whole, so the player
 * isn't a dot on it. A map already nearly as close stays as it is. */
const FOLLOW_NEARLY = 0.84;
/* two zooms this near are the same one */
const SAME_ZOOM = 0.001;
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
    /** the floor shown, and the last one whose sizes the view was kept within */
    floor = '';
    private keptWithin = '';
    /** the ordinary room of the floor shown (MAP-633); null until its drawing is read, or it names none */
    ordinaryRoom: number | null = null;
    /** where the player is on the floor shown, or null: not on it, or not known */
    playerPoint: () => MapPoint | null = () => null;
    /** whether that drawing's fetch has ended: until then the floor's own sizes aren't known */
    drawingRead = false;
    /** the view the Map last set by itself, which it may change while the view still is that;
     * null once the player has asked for another zoom or place: then the zoom is theirs, too */
    private opened: (Camera & { byFloor: boolean }) | null = {
        ...this.camRef.current,
        byFloor: false,
    };

    /** the page that view was sized for */
    private openedOn: Pick<StageGeometry, 'stW' | 'stH'> = UNMEASURED;

    /** the player's own last press of Follow. 'off': it doesn't come on by itself, but for a zoom in
     * from the whole map; 'on': it stays on into the next floor and place; null: the Follow that is on
     * is the Map's. The panel lends one that outlasts it (`followMemo`) */
    followPress: { current: 'on' | 'off' | null } = { current: null };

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

    private isOffMiddle(): boolean {
        const c = this.camRef.current;
        const middle = middleAt(this.geomRef.current, c.zoom);
        return Math.hypot(c.panX - middle.panX, c.panY - middle.panY) > OFF_MIDDLE_PX;
    }

    syncHudState = (): void => {
        const c = this.camRef.current;
        const presets = this.presets();
        const now: HudState = {
            zoomPct: Math.round(c.zoom * 100),
            follow: c.follow,
            offMiddle: this.isOffMiddle(),
            steps: presets.length,
            step: stepAt(presets, this.zoomOnSteps()),
        };
        this.setHud(prev => (sameHud(prev, now) ? prev : now));
    };

    private pageRoom = (): PageRoom => pageRoomOf(this.geomRef.current, this.vbW);

    /** The zoom as the button counts it: a floor still as it opened is at its opening step, though the
     * page, and the steps with it, has changed size a little since. */
    private zoomOnSteps(): number {
        const { zoom } = this.camRef.current;
        const opens = openingZoom(this.ordinaryRoom, this.pageRoom());
        return opens !== null && !isWholeMap(zoom) && this.isAsOpened() ? opens : zoom;
    }

    private presets = (): readonly number[] => zoomPresets(this.ordinaryRoom, this.pageRoom());

    /** The closest the floor shown zooms by hand (MAP-634). */
    maxZoom = (): number => closestZoom(this.presets());

    private zoomWithin = (zoom: number): number =>
        Math.max(MIN_ZOOM, Math.min(this.maxZoom(), zoom));

    private closeStart(): { zoom: number; at: MapPoint } | null {
        const at = this.playerPoint();
        const zoom = openingZoom(this.ordinaryRoom, this.pageRoom());
        return at && zoom !== null ? { zoom, at } : null;
    }

    /**
     * A tap on the zoom button (MAP-43): the next step closer, about the player while they are
     * followed, else about the middle of the page; after the closest, the whole floor. From the whole
     * floor, whose middle is nowhere the player asked for, it goes to them where they are on it, with
     * Follow on. How the map is turned or tilted stays.
     */
    cycleZoom = (): void => {
        this.recomputeStageGeometry();
        const c = this.camRef.current;
        const zoom = nextPreset(this.presets(), this.zoomOnSteps());
        const toPlayer = c.follow || isWholeMap(c.zoom);
        const at = toPlayer && !isWholeMap(zoom) ? this.playerPoint() : null;
        this.opened = null;
        if (!at) {
            this.zoomAroundPoint(zoom);
            return;
        }
        this.showPlayer(at, zoom, true);
        this.syncHudState();
    };

    /** Every way the Map goes to the player by itself: opening close, and the zoom button. Whether
     * Follow is then on is decided by its two callers, and nowhere else. */
    private showPlayer(at: MapPoint, zoom: number, follow: boolean): void {
        /* Follow the Map puts on is not the player's press; one they pressed stays theirs */
        const kept = this.followsAsAsked();
        this.centerAt(at.u, at.v, zoom);
        this.camRef.current.follow = follow;
        if (follow && !kept) this.followPress.current = null;
    }

    /** Whether Follow is on because the player pressed it. */
    private followsAsAsked(): boolean {
        return this.camRef.current.follow && this.followPress.current === 'on';
    }

    /** The view as it is now is the Map's own. `byFloor`: opened for the floor shown. */
    private noteOpened(byFloor: boolean): void {
        this.opened = { ...this.camRef.current, byFloor };
    }

    /** Whether the view is still the one the Map set: nobody has zoomed, dragged or centred it. */
    private isAsOpened(): boolean {
        const c = this.camRef.current;
        const was = this.opened;
        if (!was || c.follow !== was.follow || Math.abs(c.zoom - was.zoom) >= SAME_ZOOM)
            return false;
        return c.follow || Math.hypot(c.panX - was.panX, c.panY - was.panY) <= OFF_MIDDLE_PX;
    }

    /** What Follow zooms to on the floor shown: where it opens, or FOLLOW_ZOOM on one that opens whole. */
    private followZoom(): number {
        return this.closeStart()?.zoom ?? FOLLOW_ZOOM;
    }

    /** A new place, before its drawing is read: whole, or followed at Follow's own zoom where the player
     * pressed Follow. Nothing of the last place's zoom is kept: it was the size of that one. */
    openPlace = (): void => {
        this.recomputeStageGeometry();
        const c = this.camRef.current;
        if (this.followsAsAsked()) {
            this.setPan(this.followZoom(), c.panX, c.panY);
        } else {
            c.follow = false;
            this.showWhole();
        }
        this.noteOpened(false);
        this.redraw();
    };

    /**
     * MAP-633: the player's floor, once its drawing and their spot are known: on them, close enough to
     * read the room they are in, with Follow on so they stay in sight (unless they turned it off); or
     * whole, but followed where the player pressed Follow. A view the player has changed is theirs and
     * stays.
     */
    openFloor = (): void => {
        this.recomputeStageGeometry();
        const c = this.camRef.current;
        if (!this.isAsOpened()) return;
        this.openedOn = this.geomRef.current;
        /* on already, and not by a floor that opened close: put back after another place's map */
        const putBack = c.follow && this.opened?.byFloor === false;
        const close = this.closeStart();
        if (close) {
            this.showPlayer(close.at, close.zoom, this.followPress.current !== 'off');
        } else if (this.followsAsAsked() || putBack) {
            this.setPan(FOLLOW_ZOOM, c.panX, c.panY);
        } else {
            c.follow = false;
            this.showWhole();
        }
        /* one put back stays so, however often this floor opens, until the next place */
        this.noteOpened(close !== null || !putBack);
        this.redraw();
    };

    /** The page changed size, or a bar on it: a floor still as it opened, or as Follow set it, opens again
     * on another page, and any other view keeps within what the floor zooms to (MAP-634). */
    resize = (): void => {
        const own = this.isAsOpened() && (this.camRef.current.follow || this.opened?.byFloor);
        this.recomputeStageGeometry();
        const another = isAnotherPage(this.openedOn, this.geomRef.current);
        if (own && another && this.playerPoint()) this.openFloor();
        else this.keepWithinFloor();
    };

    /** A zoom past what the floor shown goes to comes back to it, once its drawing is read. A followed
     * view that was the last floor's size is then the Map's to set again, as this floor opens. */
    keepWithinFloor = (): void => {
        const asOpened = this.isAsOpened();
        const tooClose = this.drawingRead && this.camRef.current.zoom > this.maxZoom();
        if (tooClose) this.zoomAroundPoint(this.maxZoom());
        const fromElsewhere =
            tooClose && this.camRef.current.follow && this.keptWithin !== this.floor;
        if (this.drawingRead) this.keptWithin = this.floor;
        if (fromElsewhere) this.noteOpened(true);
        else if (asOpened) this.noteOpened(this.opened?.byFloor === true);
        this.syncHudState();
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

    private redraw(): void {
        this.applyCameraDom();
        this.syncHudState();
    }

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
        const asOpened = this.isAsOpened();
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
        if (asOpened) this.noteOpened(this.opened?.byFloor === true);
        this.applyCameraDom();
    };

    /** Zoom keeping the map point under (clientX, clientY), or the stage centre, in place. */
    zoomAroundPoint = (nextZoomRaw: number, clientX?: number, clientY?: number): void => {
        const stage = this.stageElRef.current;
        const c = this.camRef.current;
        const nextZoom = this.zoomWithin(nextZoomRaw);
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
        this.redraw();
    };

    /** The wheel, a double-tap or the keys: the zoom is the player's from here, though it came back. */
    zoomByHand = (zoom: number, clientX?: number, clientY?: number): void => {
        const before = this.camRef.current.zoom;
        this.zoomAroundPoint(zoom, clientX, clientY);
        if (this.camRef.current.zoom !== before) this.tookZoom();
    };

    /** The player has zoomed by hand (a pinch says so itself). */
    tookZoom = (): void => {
        this.opened = null;
    };

    /** The player's press. */
    toggleFollow = (): void => {
        const c = this.camRef.current;
        this.followPress.current = c.follow ? 'off' : 'on';
        if (!c.follow) return this.resumeFollow();
        c.follow = false;
        this.redraw();
    };

    /** Follow on, close enough to see the player: by their press, or put back by the Map itself after
     * another place's map or a shared floor, which is no press of theirs (MAP-311, MAP-509). */
    resumeFollow = (): void => {
        const c = this.camRef.current;
        c.follow = true;
        /* shown their own place again (MAP-499): an older press of Follow off is over */
        if (this.followPress.current === 'off') this.followPress.current = null;
        const zoom = this.followZoom();
        /* a zoom of their own that is close enough stays theirs, a drag's is still the Map's */
        const own = this.opened !== null || c.zoom < zoom * FOLLOW_NEARLY;
        this.setPan(own ? zoom : c.zoom, c.panX, c.panY);
        /* the Map's to better on the next floor or page, or once the drawing is read */
        if (own) this.noteOpened(false);
        this.openedOn = this.geomRef.current;
        this.redraw();
    };

    /** Centre on a viewBox point, zooming in to at least minZoom; ends follow mode. */
    centerOnMapPoint = (u: number, v: number, minZoom: number): void => {
        this.opened = null;
        this.centerAt(u, v, Math.max(this.camRef.current.zoom, minZoom));
    };

    /** Centre on a map point at exactly this zoom (within what the map zooms), lower or higher. */
    centerOnMapPointAtZoom = (u: number, v: number, zoom: number): void => {
        this.opened = null;
        this.centerAt(u, v, this.zoomWithin(zoom));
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
        this.redraw();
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
        this.redraw();
    };

    resetView = (): void => {
        this.opened = null;
        this.camRef.current.follow = false;
        this.showWhole();
        this.onResetAngles();
        this.redraw();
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
    const [hudState, setHudState] = useState(FIRST_HUD);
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
        /* the zoom button's steps are sized by the page too (MAP-43) */
        const measure = camera.resize;
        measure();
        const stage = stageElRef.current;
        const onWinResize = () => {
            measure();
            window.setTimeout(measure, RESIZE_SETTLE_MS);
        };
        window.addEventListener('resize', onWinResize);
        window.addEventListener('orientationchange', onWinResize);
        const unwatch = stage ? watchBars(stage, measure) : null;
        return () => {
            window.removeEventListener('resize', onWinResize);
            window.removeEventListener('orientationchange', onWinResize);
            unwatch?.();
        };
    }, [camera, stageElRef, vbW, vbH]);

    return { camera, hudState };
}
