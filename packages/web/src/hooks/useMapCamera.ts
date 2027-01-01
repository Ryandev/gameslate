import { useEffect, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { MIN_ZOOM, isWholeMap, zoomWithin } from './mapZoomGestures.js';
import type { Camera } from './useMapGestures.js';
import { FOLLOW_ZOOM, levelAt, nextLevel, openingZoom, type MapPoint } from '../map/zoomPresets.js';
import { FIRST_HUD, sameHud, type HudState } from './hudState.js';
import type { Camera3DAngles } from '../map/map-projection.js';
import { turnedPoint, turnedShare } from '../map/mesh-turn.js';
import { useStageResize } from './useStageResize.js';
import { GroundStandIn, groundDrawn } from './groundStandIn.js';
import {
    clampPanTo,
    fitMap,
    focalPoint,
    isAnotherPage,
    measureBars,
    middleAt,
    settleOut,
    type PagePoint,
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

/* two zooms this near are the same one */
const SAME_ZOOM = 0.001;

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
    /** how the map is turned and tilted */
    angles: Camera3DAngles = { yawDeg: 0, pitchDeg: 90 };
    onResetAngles: () => void = () => undefined;
    /** the floor shown */
    floor = '';
    /** the ordinary room of the floor shown (MAP-633); null until its drawing is read, or it names none */
    ordinaryRoom: number | null = null;
    /** where the player is on the floor shown, or null: not on it, or not known */
    playerPoint: () => MapPoint | null = () => null;
    /** the view the Map last set by itself, which it may change while the view still is that; null once
     * the player zoomed, or another screen asked for a spot */
    private opened: Camera | null = { ...this.camRef.current };
    /** the floor the view was last set on; null: a spot asked for before its floor was known */
    private setOn: string | null = '';
    /** the page that view was sized for */
    private openedOn: Pick<StageGeometry, 'stW' | 'stH'> = UNMEASURED;
    /** the floor the Map itself put Follow back on, after another place's map or a shared floor */
    private resumedOn: string | null = null;

    /** the level the player chose with the zoom button (MAP-43): every floor opens at it. The panel
     * lends one that outlasts it (`followMemo`) */
    chosenLevel: { current: number | null } = { current: null };
    /** false on another place's map and a shared floor: they open whole, and a tap there chooses nothing */
    levelIsKept = true;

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
        const now: HudState = {
            zoomPct: Math.round(c.zoom * 100),
            follow: c.follow,
            offMiddle: this.isOffMiddle(),
            step: levelAt(c.zoom),
        };
        this.setHud(prev => (sameHud(prev, now) ? prev : now));
    };

    /** Where the floor shown opens with the player on it, before they have chosen a level (MAP-633). */
    private openingLevel(): number {
        const pxPerUnit = this.geomRef.current.vpW / this.vbW;
        const roomPx = this.ordinaryRoom === null ? null : this.ordinaryRoom * pxPerUnit;
        return openingZoom(roomPx);
    }

    /** What Follow zooms to from the whole floor. */
    private followZoom(): number {
        const zoom = this.openingLevel();
        return isWholeMap(zoom) ? FOLLOW_ZOOM : zoom;
    }

    /**
     * A tap on the zoom button (MAP-43): the next level closer, about the player while they are
     * followed, else about the middle of the page; after the closest, the whole floor. From the whole
     * floor, whose middle is nowhere the player asked for, it goes to them where they are on it, with
     * Follow on. How the map is turned or tilted stays.
     */
    cycleZoom = (): void => {
        this.recomputeStageGeometry();
        const c = this.camRef.current;
        const zoom = nextLevel(c.zoom);
        if (this.levelIsKept) this.chosenLevel.current = zoom;
        const toPlayer = c.follow || isWholeMap(c.zoom);
        const at = toPlayer && !isWholeMap(zoom) ? this.playerPoint() : null;
        this.takeView();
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

    /** The view as it is now is the Map's own. */
    private noteOpened(): void {
        this.opened = { ...this.camRef.current };
        this.setOn = this.floor;
    }

    /** The view is somebody's from here on, on this floor. */
    private takeView(floor: string | null = this.floor): void {
        this.opened = null;
        this.setOn = floor;
    }

    /** Whether the view is still the one the Map set: nobody has zoomed, dragged or centred it. */
    private isAsOpened(): boolean {
        const c = this.camRef.current;
        const was = this.opened;
        if (!was || c.follow !== was.follow || Math.abs(c.zoom - was.zoom) >= SAME_ZOOM)
            return false;
        return c.follow || Math.hypot(c.panX - was.panX, c.panY - was.panY) <= OFF_MIDDLE_PX;
    }

    /** The level the player chose, where it counts; null where they chose none. */
    private keptLevel = (): number | null => (this.levelIsKept ? this.chosenLevel.current : null);

    /** The floor shown as it opens: at `opening`, on the player with
     * Follow on (unless they turned it off); whole, or followed where Follow is to stay. */
    private showStart(followed: boolean, opening: number): void {
        const c = this.camRef.current;
        const at = this.playerPoint();
        const zoom = followed && isWholeMap(opening) ? this.followZoom() : opening;
        if (at && !isWholeMap(zoom)) {
            this.showPlayer(at, zoom, followed || this.followPress.current !== 'off');
        } else {
            c.follow = followed;
            this.showMiddle(zoom);
        }
        this.openedOn = this.geomRef.current;
        this.noteOpened();
        this.redraw();
    }

    /** A new place, before its drawing is read: nothing of the view of the last one is kept. */
    openPlace = (): void => {
        this.recomputeStageGeometry();
        this.resumedOn = null;
        this.showStart(this.followsAsAsked(), this.keptLevel() ?? MIN_ZOOM);
    };

    /**
     * MAP-633: the player's floor, once its drawing and their spot are known. What was done to the view
     * on this very floor stays; coming from another, the floor opens anew.
     */
    openFloor = (): void => {
        this.recomputeStageGeometry();
        this.setOn ??= this.floor;
        if (!this.isAsOpened() && this.setOn === this.floor) return;
        const putBack = this.camRef.current.follow && this.resumedOn === this.floor;
        /* the game says where they are, and it isn't on this drawing: close up would show its middle */
        const level = this.playerPoint() ? (this.keptLevel() ?? this.openingLevel()) : MIN_ZOOM;
        this.showStart(this.followsAsAsked() || putBack, level);
    };

    /** Another floor is shown, picked by hand or walked onto (which then opens, `openFloor`): at the level
     * the player chose, but for a spot somebody asked for on it. */
    changeFloor = (): void => {
        const isAskedFor = !this.opened && (this.setOn === null || this.setOn === this.floor);
        const chosen = this.keptLevel();
        if (isAskedFor) return;
        const asOpened = this.isAsOpened();
        if (chosen !== null) this.zoomAroundPoint(chosen);
        if (chosen !== null || asOpened) this.noteOpened();
    };

    /** The page changed size, or a bar on it: a floor still as it opened, or as Follow set it, opens again
     * on another page. */
    resize = (): void => {
        const own = this.isAsOpened();
        this.recomputeStageGeometry();
        const another = isAnotherPage(this.openedOn, this.geomRef.current);
        if (own && another && this.playerPoint()) this.openFloor();
        else this.syncHudState();
    };

    /** the pan the map may have at `zoom`; one lower than now takes it back toward the middle */
    clampPan = (zoom: number, panX: number, panY: number): Pan => {
        const geom = this.geomRef.current;
        const turned = turnedShare(this.vbW, this.vbH, this.angles);
        const kept = clampPanTo(geom, zoom, { panX, panY }, turned);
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

    private showMiddle(zoom: number): void {
        const { panX, panY } = middleAt(this.geomRef.current, zoom);
        this.setPan(zoom, panX, panY);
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
        if (asOpened) this.noteOpened();
        this.applyCameraDom();
    };

    /**
     * MAP-650: the map is turned or tilted to `to`, and what is drawn at `at` (the middle of the page where
     * none is given) stays there. Followed, the player is kept in the middle by Follow itself; the whole map
     * turns about its own middle. The page is drawn by the caller, with the angles.
     */
    turnTo = (to: Camera3DAngles, at?: PagePoint): void => {
        const stage = this.stageElRef.current;
        const c = this.camRef.current;
        if (stage) this.recomputeStageGeometry();
        const from = this.angles;
        this.angles = to;
        if (!stage || c.follow || isWholeMap(c.zoom)) return;
        const asOpened = this.isAsOpened();
        const { x, y } = focalPoint(stage, at);
        const { vpW, vpH } = this.geomRef.current;
        const [perU, perV] = [(vpW * c.zoom) / this.vbW, (vpH * c.zoom) / this.vbH];
        const was = { u: (x - c.panX) / perU, v: (y - c.panY) / perV };
        const is = turnedPoint(was, { from, to }, this);
        this.setPan(c.zoom, x - is.u * perU, y - is.v * perV);
        if (asOpened) this.noteOpened();
    };

    /** Zoom keeping the map point under (clientX, clientY), or the stage centre, in place. */
    zoomAroundPoint = (nextZoomRaw: number, clientX?: number, clientY?: number): void => {
        const stage = this.stageElRef.current;
        const c = this.camRef.current;
        const nextZoom = zoomWithin(nextZoomRaw);
        if (!stage) {
            c.zoom = nextZoom;
        } else {
            this.recomputeStageGeometry();
            const at =
                clientX === undefined || clientY === undefined ? undefined : { clientX, clientY };
            const { x, y } = focalPoint(stage, at);
            const mapX = (x - c.panX) / c.zoom;
            const mapY = (y - c.panY) / c.zoom;
            this.setPan(nextZoom, x - mapX * nextZoom, y - mapY * nextZoom);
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
    tookZoom = (): void => this.takeView();

    /** The player has dragged the map; one that moved nothing (the whole map stays put) took nothing. */
    tookDrag = (): void => {
        if (!this.isAsOpened()) this.takeView();
    };

    /** The player pressed Follow on, here or on another place's map: it zooms in, which ends a choice of
     * the whole floor (MAP-43). */
    noteFollowPressed = (): void => {
        this.followPress.current = 'on';
        if (this.chosenLevel.current === MIN_ZOOM) this.chosenLevel.current = null;
    };

    /** The player's press. */
    toggleFollow = (): void => {
        const c = this.camRef.current;
        if (!c.follow) {
            this.noteFollowPressed();
            return this.resumeFollow();
        }
        this.followPress.current = 'off';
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
        this.resumedOn = this.floor;
        const fromWhole = isWholeMap(c.zoom);
        if (fromWhole) this.setPan(this.followZoom(), c.panX, c.panY);
        /* the Map's to better on another page, or once the drawing is read; a zoom of the player's own stays theirs */
        if (fromWhole || this.opened) this.noteOpened();
        this.openedOn = this.geomRef.current;
        this.redraw();
    };

    /** Centre on a viewBox point, zooming in to at least minZoom; ends follow mode. `floor`: the one the
     * point is on, where that isn't shown yet; null where nothing says. */
    centerOnMapPoint = (
        u: number,
        v: number,
        minZoom: number,
        floor: string | null = this.floor,
    ): void => {
        this.takeView(floor);
        this.centerAt(u, v, Math.max(this.camRef.current.zoom, minZoom));
    };

    /** Centre on a map point at exactly this zoom (within what the map zooms), lower or higher: the Map's
     * own, to keep the place over a change of floor (MAP-334). */
    centerOnMapPointAtZoom = (u: number, v: number, zoom: number): void => {
        this.centerAt(u, v, zoomWithin(zoom));
        this.noteOpened();
    };

    /* the whole map has every point on the screen: it is shown in the middle, not pushed aside */
    private centerAt(u: number, v: number, zoom: number): void {
        this.recomputeStageGeometry();
        const { stW, stH, vpW, vpH } = this.geomRef.current;
        this.camRef.current.follow = false;
        if (isWholeMap(zoom)) {
            this.showMiddle(MIN_ZOOM);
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
        this.showMiddle(MIN_ZOOM);
        this.noteOpened();
        this.redraw();
    };

    resetView = (): void => {
        this.takeView();
        this.camRef.current.follow = false;
        this.showMiddle(MIN_ZOOM);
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

    useStageResize(camera, { stageElRef, vbW, vbH });

    return { camera, hudState };
}
