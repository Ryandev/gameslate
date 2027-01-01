import { useEffect } from 'react';
import { guardNotNull } from '@mabelguide/sdk';
import type { MutableRefObject } from 'react';
import type { Camera3DAngles } from '../map/map-projection.js';
import { useLatest } from './useLatest.js';
import {
    CONTROL_SELECTOR,
    MARKER_SELECTOR,
    closestFromEvent,
    swallowNextClick,
} from './stageTargets.js';
import { onMouseDown, onMouseMove, onMouseUp } from './mapMouseGestures.js';
import {
    isWholeMap,
    zoomWithin,
    onDoubleClick,
    onWheel,
    onZoomKey,
    toggleZoomAt,
} from './mapZoomGestures.js';

/*
 * The map's touch and mouse gestures: one-finger pan, two-finger pinch zoom (twist to
 * rotate, two-finger drag to tilt when a 3D mesh is shown), double-tap zoom, long-press / right-
 * click for a note, mouse drag pan, shift/middle-drag orbit, and the wheel, double-click and key
 * zoom (mapZoomGestures). Registered once on the
 * stage; the map's camera helpers are read through a ref, so they are always the current ones.
 */

/** how long a finger holds still for a long press, and how far it may wander and still be one */
export const LONG_PRESS_MS = 430;
export const LONG_PRESS_SLOP_PX = 8;
const DOUBLE_TAP_MS = 280;
/* A gesture that starts on an overlay card (Ask AI reply, Nudge, options) belongs to that card:
 * the map must not pan/zoom or preventDefault it, or long replies can't be scrolled. */
const OVERLAY_SELECTOR = '.panel-config-pop, .spot-popover';

export interface Camera {
    zoom: number;
    panX: number;
    panY: number;
    follow: boolean;
}

export interface GestureEnv {
    stageElRef: MutableRefObject<HTMLDivElement | null>;
    camRef: MutableRefObject<Camera>;
    angles3dRef: MutableRefObject<Camera3DAngles>;
    /** turns or tilts the map, the spot at `at` (or in the middle of the page) staying there (MAP-648) */
    turnTo: (angles: Camera3DAngles, at?: { clientX: number; clientY: number }) => void;
    applyCameraDom: () => void;
    syncHudState: () => void;
    clampPan: (zoom: number, panX: number, panY: number) => { panX: number; panY: number };
    /** told that a pinch changed the zoom: it is the player's from here (MAP-633) */
    tookZoom: () => void;
    /** the player has dragged the map, a little further each time */
    tookDrag: () => void;
    gesturesEnabledRef: MutableRefObject<boolean>;
    canTiltRef: MutableRefObject<boolean>;
    recomputeStageGeometryRef: MutableRefObject<() => void>;
    zoomAroundPointRef: MutableRefObject<
        (zoom: number, clientX?: number, clientY?: number) => void
    >;
    suppressTapUntilRef: MutableRefObject<number>;
    openNoteAtClientPosRef: MutableRefObject<((x: number, y: number) => void) | null>;
    bareTapRef: MutableRefObject<((x: number, y: number) => void) | null>;
}

/** What a gesture in progress remembers between events. */
interface GestureState {
    dragActive: boolean;
    lastX: number;
    lastY: number;
    pinchDist: number;
    lastAngleRad: number;
    accumTwistDeg: number;
    twistUnlocked: boolean;
    lastMidX: number;
    lastMidY: number;
    lastTapAt: number;
    movedDuringTouch: boolean;
    startTouchX: number;
    startTouchY: number;
    longPressTimer: number | null;
    /** The finger down now has long-pressed (opened a note): its lift ends the press, not a tap. */
    longPressed: boolean;
    touchOnOverlay: boolean;
    /** the finger down now began on a marker: until it moves the touch is the marker's own tap */
    touchOnMarker: boolean;
    mouseDown: boolean;
    mouseMoved: boolean;
    mouseOnMarker: boolean;
    mouseStartX: number;
    mouseStartY: number;
    orbitMouseDown: boolean;
}

export interface GestureCtx {
    g: GestureState;
    stage: HTMLDivElement;
    env: () => GestureEnv;
}

const touchDist = (t0: Touch, t1: Touch) =>
    Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);

function clearLongPress(ctx: GestureCtx): void {
    const { g } = ctx;
    if (g.longPressTimer !== null) {
        window.clearTimeout(g.longPressTimer);
        g.longPressTimer = null;
    }
}

/* Callers check `touches.length` first, so a missing touch is a bug. */
function touchAt(e: TouchEvent, index: number): Touch {
    const touch = e.touches[index];
    guardNotNull(touch, () => `no touch at ${index}`);
    return touch;
}

function onTouchStart(ctx: GestureCtx, e: TouchEvent): void {
    const { g } = ctx;
    const env = ctx.env();
    g.touchOnOverlay = Boolean(closestFromEvent(e, OVERLAY_SELECTOR));
    const control = closestFromEvent(e, CONTROL_SELECTOR);
    const onMarker = control?.closest(MARKER_SELECTOR) != null;
    if (g.touchOnOverlay || (control && !onMarker)) return;
    /* the map is covered in markers: a finger that starts on one drags the map like any other, and
     * one that stays still leaves the marker its own tap (MAP-584) */
    g.touchOnMarker = onMarker && e.touches.length === 1;
    // Prevent iPadOS / iOS Safari from opening the native tap-and-hold callout / context menu / magnifier
    if (!g.touchOnMarker) e.preventDefault();
    if (e.touches.length === 2) {
        clearLongPress(ctx);
        g.dragActive = false;
        g.movedDuringTouch = true;
        const first = touchAt(e, 0);
        const second = touchAt(e, 1);
        g.pinchDist = touchDist(first, second);
        g.lastAngleRad = Math.atan2(second.clientY - first.clientY, second.clientX - first.clientX);
        g.accumTwistDeg = 0;
        g.twistUnlocked = false;
        g.lastMidX = 0.5 * (first.clientX + second.clientX);
        g.lastMidY = 0.5 * (first.clientY + second.clientY);
    } else if (e.touches.length === 1) {
        const only = touchAt(e, 0);
        g.movedDuringTouch = false;
        g.longPressed = false;
        g.startTouchX = only.clientX;
        g.startTouchY = only.clientY;
        g.lastX = g.startTouchX;
        g.lastY = g.startTouchY;
        g.dragActive = true;
        clearLongPress(ctx);
        if (g.touchOnMarker) return;
        g.longPressTimer = window.setTimeout(() => {
            g.longPressTimer = null;
            if (!g.movedDuringTouch) {
                g.dragActive = false;
                g.longPressed = true;
                env.suppressTapUntilRef.current = Date.now() + 650;
                navigator.vibrate?.(15);
                env.openNoteAtClientPosRef.current?.(g.startTouchX, g.startTouchY);
            }
        }, LONG_PRESS_MS);
    }
}

interface PinchSample {
    newDist: number;
    newAngleRad: number;
    midX: number;
    midY: number;
    /** Finger spread relative to the last sample (1 when the pinch has only just started). */
    scaleFactor: number;
}

/* Twisting two fingers rotates the map once past a small dead zone; dragging them up or down
 * together tilts a 3D mesh (up: steeper cutaway, down to 30°; down: flat at 90°). What is between them
 * stays there (MAP-648). */
function twistAndTilt(ctx: GestureCtx, { newAngleRad, midY, scaleFactor }: PinchSample): void {
    const { g } = ctx;
    const env = ctx.env();
    let dAng = ((newAngleRad - g.lastAngleRad) * 180) / Math.PI;
    if (dAng > 180) dAng -= 360;
    if (dAng < -180) dAng += 360;
    g.accumTwistDeg += dAng;
    if (!g.twistUnlocked && Math.abs(g.accumTwistDeg) > 4.5) {
        g.twistUnlocked = true;
    }
    const dyMid = midY - g.lastMidY;
    const isSteadySpread = scaleFactor > 0.94 && scaleFactor < 1.06;
    const nextYaw = g.twistUnlocked
        ? (((env.angles3dRef.current.yawDeg - dAng) % 360) + 360) % 360
        : env.angles3dRef.current.yawDeg;
    // Dragging 2 fingers UP/DOWN tilts 3D pitch (up -> steeper 3D cutaway down to 30°, down -> flat 90°)
    const nextPitch =
        env.canTiltRef.current && isSteadySpread && Math.abs(dyMid) > 0.6 && Math.abs(dAng) < 3.5
            ? Math.max(30, Math.min(90, env.angles3dRef.current.pitchDeg + dyMid * 0.35))
            : env.angles3dRef.current.pitchDeg;

    if (
        Math.abs(nextYaw - env.angles3dRef.current.yawDeg) > 0.05 ||
        Math.abs(nextPitch - env.angles3dRef.current.pitchDeg) > 0.05
    ) {
        /* about where the fingers were: the pan then goes with them (`pinchZoom`) */
        const between = { clientX: g.lastMidX, clientY: g.lastMidY };
        env.turnTo({ yawDeg: nextYaw, pitchDeg: nextPitch }, between);
    }
}

/** Zoom about the fingers' midpoint (and pan with them, unless a 3D mesh owns two-finger drag). */
function pinchZoom(ctx: GestureCtx, { midX, midY, scaleFactor }: PinchSample): void {
    const { g } = ctx;
    const env = ctx.env();
    const c = env.camRef.current;
    env.recomputeStageGeometryRef.current();
    const nextZoom = zoomWithin(c.zoom * scaleFactor);
    const rect = ctx.stage.getBoundingClientRect();
    const fx = midX - rect.left;
    const fy = midY - rect.top;
    const mapX = (fx - c.panX) / c.zoom;
    const mapY = (fy - c.panY) / c.zoom;
    /* pinched out to the whole map, the fingers no longer carry it: it stays in the middle */
    const held = isWholeMap(nextZoom) || (env.gesturesEnabledRef.current && env.canTiltRef.current);
    const panDx = held ? 0 : midX - g.lastMidX;
    const panDy = held ? 0 : midY - g.lastMidY;
    const rawPanX = fx - mapX * nextZoom + panDx;
    const rawPanY = fy - mapY * nextZoom + panDy;
    const clamped = env.clampPan(nextZoom, rawPanX, rawPanY);
    if (nextZoom !== c.zoom) env.tookZoom();
    c.zoom = nextZoom;
    if (isWholeMap(nextZoom)) c.follow = false;
    c.panX = clamped.panX;
    c.panY = clamped.panY;
    env.applyCameraDom();
}

function onPinchMove(ctx: GestureCtx, e: TouchEvent, t0: Touch, t1: Touch): void {
    const { g } = ctx;
    clearLongPress(ctx);
    e.preventDefault();
    const newDist = touchDist(t0, t1);
    const sample: PinchSample = {
        newDist,
        newAngleRad: Math.atan2(t1.clientY - t0.clientY, t1.clientX - t0.clientX),
        midX: 0.5 * (t0.clientX + t1.clientX),
        midY: 0.5 * (t0.clientY + t1.clientY),
        scaleFactor: g.pinchDist > 8 ? newDist / g.pinchDist : 1,
    };
    if (ctx.env().gesturesEnabledRef.current) twistAndTilt(ctx, sample);
    if (g.pinchDist > 8) pinchZoom(ctx, sample);
    g.pinchDist = newDist;
    g.lastAngleRad = sample.newAngleRad;
    g.lastMidX = sample.midX;
    g.lastMidY = sample.midY;
}

/** One finger pans the map, once it has moved further than a finger held still wanders: the pan then
 * catches up from where the finger came down. */
function onDragMove(ctx: GestureCtx, e: TouchEvent, finger: Touch): void {
    const { g } = ctx;
    const env = ctx.env();
    const c = env.camRef.current;
    if (!g.movedDuringTouch) {
        const wandered = Math.hypot(finger.clientX - g.startTouchX, finger.clientY - g.startTouchY);
        if (wandered <= LONG_PRESS_SLOP_PX) return;
        g.movedDuringTouch = true;
        clearLongPress(ctx);
    }
    c.follow = false;
    e.preventDefault();
    const clamped = env.clampPan(
        c.zoom,
        c.panX + finger.clientX - g.lastX,
        c.panY + finger.clientY - g.lastY,
    );
    c.panX = clamped.panX;
    c.panY = clamped.panY;
    env.tookDrag();
    g.lastX = finger.clientX;
    g.lastY = finger.clientY;
    env.applyCameraDom();
}

function onTouchMove(ctx: GestureCtx, e: TouchEvent): void {
    const { g } = ctx;
    if (g.touchOnOverlay || closestFromEvent(e, OVERLAY_SELECTOR)) return;
    const [t0, t1] = [e.touches[0], e.touches[1]];
    if (e.touches.length === 2 && t0 && t1) onPinchMove(ctx, e, t0, t1);
    else if (e.touches.length === 1 && t0 && g.dragActive) onDragMove(ctx, e, t0);
}

/* After a bare tap, the browser may still send a click for it: ignore taps on the stage this long. */
const TAP_CLICK_SUPPRESS_MS = 420;

/** A lifted finger that didn't move and isn't on a button, pin or card: the touch point, else null. */
function bareTapPoint(g: GestureState, e: TouchEvent): Touch | null {
    const t = e.changedTouches[0];
    if (g.movedDuringTouch || g.longPressed || e.changedTouches.length !== 1 || !t) return null;
    return closestFromEvent(
        e,
        `${CONTROL_SELECTOR}, .panel-config-pop, .spot-popover, ${MARKER_SELECTOR}`,
    )
        ? null
        : t;
}

/* Last finger up: a double-tap zooms in (or back out); a single bare tap goes to the map's tap
 * handler. The double-tap is checked before the click-suppression window, which the first tap
 * itself opened and would otherwise swallow the second (double-tap zoom never worked on touch). */
function onLastFingerUp(ctx: GestureCtx, e: TouchEvent): void {
    const { g } = ctx;
    const env = ctx.env();
    g.dragActive = false;
    g.pinchDist = 0;
    const now = Date.now();
    const tap = bareTapPoint(g, e);
    if (tap && g.lastTapAt > 0 && now - g.lastTapAt < DOUBLE_TAP_MS) {
        toggleZoomAt(env, tap.clientX, tap.clientY);
        g.lastTapAt = 0;
        return;
    }
    if (now < env.suppressTapUntilRef.current) {
        g.lastTapAt = 0;
        return;
    }
    if (tap) {
        g.lastTapAt = now;
        env.suppressTapUntilRef.current = now + TAP_CLICK_SUPPRESS_MS;
        env.bareTapRef.current?.(tap.clientX, tap.clientY);
    }
    env.syncHudState();
}

function onTouchEnd(ctx: GestureCtx, e: TouchEvent): void {
    const { g } = ctx;
    clearLongPress(ctx);
    if (g.touchOnOverlay) {
        if (e.touches.length === 0) g.touchOnOverlay = false;
        return;
    }
    const remaining = e.touches[0];
    if (e.touches.length === 0) {
        /* a drag that began on a marker must not also press it */
        if (g.touchOnMarker && g.movedDuringTouch) swallowNextClick(ctx.stage);
        g.touchOnMarker = false;
        onLastFingerUp(ctx, e);
    } else if (e.touches.length === 1 && remaining) {
        g.pinchDist = 0;
        g.lastX = remaining.clientX;
        g.lastY = remaining.clientY;
        g.dragActive = true;
    }
}

/** The system took the touch (a call, an edge swipe): nothing of it is left for the next one. */
function onTouchCancel(ctx: GestureCtx): void {
    const { g } = ctx;
    clearLongPress(ctx);
    g.dragActive = false;
    g.touchOnMarker = false;
    g.touchOnOverlay = false;
    g.movedDuringTouch = false;
    g.pinchDist = 0;
    ctx.env().syncHudState();
}

export function useMapGestures(env: GestureEnv): void {
    const envRef = useLatest(env);
    useEffect(() => {
        const stage = envRef.current.stageElRef.current;
        if (!stage) return;
        const g: GestureState = {
            dragActive: false,
            lastX: 0,
            lastY: 0,
            pinchDist: 0,
            lastAngleRad: 0,
            accumTwistDeg: 0,
            twistUnlocked: false,
            lastMidX: 0,
            lastMidY: 0,
            lastTapAt: 0,
            movedDuringTouch: false,
            startTouchX: 0,
            startTouchY: 0,
            longPressTimer: null,
            longPressed: false,
            touchOnOverlay: false,
            touchOnMarker: false,
            mouseDown: false,
            mouseMoved: false,
            mouseOnMarker: false,
            mouseStartX: 0,
            mouseStartY: 0,
            orbitMouseDown: false,
        };
        const ctx: GestureCtx = { g, stage, env: () => envRef.current };
        const on = {
            touchstart: (e: TouchEvent) => onTouchStart(ctx, e),
            touchmove: (e: TouchEvent) => onTouchMove(ctx, e),
            touchend: (e: TouchEvent) => onTouchEnd(ctx, e),
            touchcancel: () => onTouchCancel(ctx),
            mousedown: (e: MouseEvent) => onMouseDown(ctx, e),
            mousemove: (e: MouseEvent) => onMouseMove(ctx, e),
            mouseup: () => onMouseUp(ctx),
            wheel: (e: WheelEvent) => onWheel(ctx, e),
            dblclick: (e: MouseEvent) => onDoubleClick(ctx, e),
            keydown: (e: KeyboardEvent) => onZoomKey(ctx, e),
        };
        stage.addEventListener('touchstart', on.touchstart, { passive: false });
        stage.addEventListener('touchmove', on.touchmove, { passive: false });
        stage.addEventListener('touchend', on.touchend);
        stage.addEventListener('touchcancel', on.touchcancel);
        stage.addEventListener('mousedown', on.mousedown);
        window.addEventListener('mousemove', on.mousemove);
        window.addEventListener('mouseup', on.mouseup);
        stage.addEventListener('wheel', on.wheel, { passive: false });
        stage.addEventListener('dblclick', on.dblclick);
        stage.addEventListener('keydown', on.keydown);
        return () => {
            clearLongPress(ctx);
            stage.removeEventListener('touchstart', on.touchstart);
            stage.removeEventListener('touchmove', on.touchmove);
            stage.removeEventListener('touchend', on.touchend);
            stage.removeEventListener('touchcancel', on.touchcancel);
            stage.removeEventListener('mousedown', on.mousedown);
            window.removeEventListener('mousemove', on.mousemove);
            window.removeEventListener('mouseup', on.mouseup);
            stage.removeEventListener('wheel', on.wheel);
            stage.removeEventListener('dblclick', on.dblclick);
            stage.removeEventListener('keydown', on.keydown);
        };
    }, [envRef]);
}
