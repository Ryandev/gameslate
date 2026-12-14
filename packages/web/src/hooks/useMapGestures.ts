import { useEffect } from 'react';
import type { MutableRefObject } from 'react';
import type { Camera3DAngles } from '../map-projection.js';
import { useLatest } from './useLatest.js';
import { CONTROL_SELECTOR, closestFromEvent } from './stageTargets.js';

/*
 * The map's touch and mouse gestures: one-finger pan when zoomed, two-finger pinch zoom (twist to
 * rotate, two-finger drag to tilt when a 3D mesh is shown), double-tap zoom, long-press / right-
 * click for a note, mouse drag pan, shift/middle-drag orbit and wheel zoom. Registered once on the
 * stage; the map's camera helpers are read through a ref, so they are always the current ones.
 */

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 6;
const LONG_PRESS_MS = 430;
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
    setAngles3d: (angles: Camera3DAngles) => void;
    applyCameraDom: () => void;
    syncHudState: () => void;
    clampPan: (zoom: number, panX: number, panY: number) => { panX: number; panY: number };
    gesturesEnabledRef: MutableRefObject<boolean>;
    hasMeshRef: MutableRefObject<boolean>;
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
    mouseDown: boolean;
    orbitMouseDown: boolean;
}

interface GestureCtx {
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

function onTouchStart(ctx: GestureCtx, e: TouchEvent): void {
    const { g } = ctx;
    const env = ctx.env();
    g.touchOnOverlay = Boolean(closestFromEvent(e, OVERLAY_SELECTOR));
    if (g.touchOnOverlay || closestFromEvent(e, CONTROL_SELECTOR)) {
        return;
    }
    // Prevent iPadOS / iOS Safari from opening the native tap-and-hold callout / context menu / magnifier
    e.preventDefault();
    if (e.touches.length === 2) {
        clearLongPress(ctx);
        g.dragActive = false;
        g.movedDuringTouch = true;
        g.pinchDist = touchDist(e.touches[0], e.touches[1]);
        g.lastAngleRad = Math.atan2(
            e.touches[1].clientY - e.touches[0].clientY,
            e.touches[1].clientX - e.touches[0].clientX,
        );
        g.accumTwistDeg = 0;
        g.twistUnlocked = false;
        g.lastMidX = 0.5 * (e.touches[0].clientX + e.touches[1].clientX);
        g.lastMidY = 0.5 * (e.touches[0].clientY + e.touches[1].clientY);
    } else if (e.touches.length === 1) {
        g.movedDuringTouch = false;
        g.longPressed = false;
        g.startTouchX = e.touches[0].clientX;
        g.startTouchY = e.touches[0].clientY;
        g.lastX = g.startTouchX;
        g.lastY = g.startTouchY;
        g.dragActive = env.camRef.current.zoom > 1.02;
        clearLongPress(ctx);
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
 * together tilts a 3D mesh (up: steeper cutaway, down to 30°; down: flat at 90°). */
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
        env.hasMeshRef.current && isSteadySpread && Math.abs(dyMid) > 0.6 && Math.abs(dAng) < 3.5
            ? Math.max(30, Math.min(90, env.angles3dRef.current.pitchDeg + dyMid * 0.35))
            : env.angles3dRef.current.pitchDeg;

    if (
        Math.abs(nextYaw - env.angles3dRef.current.yawDeg) > 0.05 ||
        Math.abs(nextPitch - env.angles3dRef.current.pitchDeg) > 0.05
    ) {
        env.angles3dRef.current = { yawDeg: nextYaw, pitchDeg: nextPitch };
        env.setAngles3d(env.angles3dRef.current);
    }
}

/** Zoom about the fingers' midpoint (and pan with them, unless a 3D mesh owns two-finger drag). */
function pinchZoom(ctx: GestureCtx, { midX, midY, scaleFactor }: PinchSample): void {
    const { g } = ctx;
    const env = ctx.env();
    const c = env.camRef.current;
    env.recomputeStageGeometryRef.current();
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, c.zoom * scaleFactor));
    const rect = ctx.stage.getBoundingClientRect();
    const fx = midX - rect.left;
    const fy = midY - rect.top;
    const mapX = (fx - c.panX) / c.zoom;
    const mapY = (fy - c.panY) / c.zoom;
    const panDx = env.gesturesEnabledRef.current && env.hasMeshRef.current ? 0 : midX - g.lastMidX;
    const panDy = env.gesturesEnabledRef.current && env.hasMeshRef.current ? 0 : midY - g.lastMidY;
    const rawPanX = fx - mapX * nextZoom + panDx;
    const rawPanY = fy - mapY * nextZoom + panDy;
    const clamped = env.clampPan(nextZoom, rawPanX, rawPanY);
    c.zoom = nextZoom;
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

/** One finger pans a zoomed (or tilted) map. */
function onDragMove(ctx: GestureCtx, e: TouchEvent): void {
    const { g } = ctx;
    const env = ctx.env();
    const c = env.camRef.current;
    const dx = e.touches[0].clientX - g.lastX;
    const dy = e.touches[0].clientY - g.lastY;
    if (Math.hypot(dx, dy) > 3) {
        g.movedDuringTouch = true;
        if (c.follow) c.follow = false;
    }
    e.preventDefault();
    const clamped = env.clampPan(c.zoom, c.panX + dx, c.panY + dy);
    c.panX = clamped.panX;
    c.panY = clamped.panY;
    g.lastX = e.touches[0].clientX;
    g.lastY = e.touches[0].clientY;
    env.applyCameraDom();
}

function onTouchMove(ctx: GestureCtx, e: TouchEvent): void {
    const { g } = ctx;
    const env = ctx.env();
    if (g.touchOnOverlay || closestFromEvent(e, OVERLAY_SELECTOR)) return;
    const [t0, t1] = [e.touches[0], e.touches[1]];
    /* a finger that wanders more than 8 px is a drag, not a long-press */
    if (e.touches.length === 1 && t0 && g.longPressTimer !== null) {
        if (Math.hypot(t0.clientX - g.startTouchX, t0.clientY - g.startTouchY) > 8)
            clearLongPress(ctx);
    }
    if (e.touches.length === 2 && t0 && t1) {
        onPinchMove(ctx, e, t0, t1);
        return;
    }
    const c = env.camRef.current;
    if (
        e.touches.length === 1 &&
        (g.dragActive || c.zoom > 1.02 || env.angles3dRef.current.pitchDeg < 89)
    ) {
        onDragMove(ctx, e);
    }
}

/* After a bare tap, the browser may still send a click for it: ignore taps on the stage this long. */
const TAP_CLICK_SUPPRESS_MS = 420;
const DOUBLE_TAP_ZOOM = 2.35;

/** A lifted finger that didn't move and isn't on a button, pin or card: the touch point, else null. */
function bareTapPoint(g: GestureState, e: TouchEvent): Touch | null {
    const t = e.changedTouches[0];
    if (g.movedDuringTouch || g.longPressed || e.changedTouches.length !== 1 || !t) return null;
    return closestFromEvent(
        e,
        `${CONTROL_SELECTOR}, .panel-config-pop, .spot-popover, .map-landmark`,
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
        const targetZ = env.camRef.current.zoom > 1.3 ? 1 : DOUBLE_TAP_ZOOM;
        env.zoomAroundPointRef.current(targetZ, tap.clientX, tap.clientY);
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
        onLastFingerUp(ctx, e);
    } else if (e.touches.length === 1 && remaining) {
        g.pinchDist = 0;
        g.lastX = remaining.clientX;
        g.lastY = remaining.clientY;
        g.dragActive = ctx.env().camRef.current.zoom > 1.02;
    }
}

function onMouseDown(ctx: GestureCtx, e: MouseEvent): void {
    const { g } = ctx;
    const env = ctx.env();
    if (closestFromEvent(e, `${CONTROL_SELECTOR}, .panel-config-pop, .spot-popover`)) return;
    if ((e.button === 0 && e.shiftKey) || e.button === 1) {
        if (!env.gesturesEnabledRef.current) return;
        g.orbitMouseDown = true;
        g.lastX = e.clientX;
        g.lastY = e.clientY;
        return;
    }
    if (e.button !== 0 || env.camRef.current.zoom <= 1.02) return;
    g.mouseDown = true;
    g.lastX = e.clientX;
    g.lastY = e.clientY;
}

function onMouseMove(ctx: GestureCtx, e: MouseEvent): void {
    const { g } = ctx;
    const env = ctx.env();
    if (g.orbitMouseDown) {
        const dx = e.clientX - g.lastX;
        const dy = e.clientY - g.lastY;
        g.lastX = e.clientX;
        g.lastY = e.clientY;
        const nextYaw = (((env.angles3dRef.current.yawDeg + dx * 0.45) % 360) + 360) % 360;
        const nextPitch = env.hasMeshRef.current
            ? Math.max(30, Math.min(90, env.angles3dRef.current.pitchDeg + dy * 0.35))
            : env.angles3dRef.current.pitchDeg;
        env.angles3dRef.current = { yawDeg: nextYaw, pitchDeg: nextPitch };
        env.setAngles3d(env.angles3dRef.current);
        return;
    }
    if (!g.mouseDown) return;
    const c = env.camRef.current;
    const dx = e.clientX - g.lastX;
    const dy = e.clientY - g.lastY;
    if (Math.hypot(dx, dy) > 2 && c.follow) c.follow = false;
    const clamped = env.clampPan(c.zoom, c.panX + dx, c.panY + dy);
    c.panX = clamped.panX;
    c.panY = clamped.panY;
    g.lastX = e.clientX;
    g.lastY = e.clientY;
    env.applyCameraDom();
}

function onMouseUp(ctx: GestureCtx): void {
    const { g } = ctx;
    const env = ctx.env();
    if (g.orbitMouseDown) {
        g.orbitMouseDown = false;
    }
    if (g.mouseDown) {
        g.mouseDown = false;
        env.syncHudState();
    }
}

function onWheel(ctx: GestureCtx, e: WheelEvent): void {
    const env = ctx.env();
    if (closestFromEvent(e, '.panel-config-pop, .spot-popover')) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    env.zoomAroundPointRef.current(env.camRef.current.zoom * factor, e.clientX, e.clientY);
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
            mouseDown: false,
            orbitMouseDown: false,
        };
        const ctx: GestureCtx = { g, stage, env: () => envRef.current };
        const on = {
            touchstart: (e: TouchEvent) => onTouchStart(ctx, e),
            touchmove: (e: TouchEvent) => onTouchMove(ctx, e),
            touchend: (e: TouchEvent) => onTouchEnd(ctx, e),
            touchcancel: () => clearLongPress(ctx),
            mousedown: (e: MouseEvent) => onMouseDown(ctx, e),
            mousemove: (e: MouseEvent) => onMouseMove(ctx, e),
            mouseup: () => onMouseUp(ctx),
            wheel: (e: WheelEvent) => onWheel(ctx, e),
        };
        stage.addEventListener('touchstart', on.touchstart, { passive: false });
        stage.addEventListener('touchmove', on.touchmove, { passive: false });
        stage.addEventListener('touchend', on.touchend);
        stage.addEventListener('touchcancel', on.touchcancel);
        stage.addEventListener('mousedown', on.mousedown);
        window.addEventListener('mousemove', on.mousemove);
        window.addEventListener('mouseup', on.mouseup);
        stage.addEventListener('wheel', on.wheel, { passive: false });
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
        };
    }, [envRef]);
}
