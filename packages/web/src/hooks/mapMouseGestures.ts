import { PAN_MIN_ZOOM } from './mapZoomGestures.js';
import type { GestureCtx } from './useMapGestures.js';
import {
    CONTROL_SELECTOR,
    DRAG_PX,
    MARKER_SELECTOR,
    closestFromEvent,
    swallowNextClick,
} from './stageTargets.js';

/* The map's mouse gestures: drag pan (zoomed in), shift/middle-drag orbit. */

export function onMouseDown(ctx: GestureCtx, e: MouseEvent): void {
    const { g } = ctx;
    const env = ctx.env();
    /* a marker is a button, but the map is covered in them: a press that starts on one drags the
     * map like any other (the click that ends a drag is swallowed in onMouseUp) */
    const control = closestFromEvent(e, CONTROL_SELECTOR);
    const onMarker = control?.closest(MARKER_SELECTOR) != null;
    if ((control && !onMarker) || closestFromEvent(e, '.panel-config-pop, .spot-popover')) return;
    if ((e.button === 0 && e.shiftKey) || e.button === 1) {
        if (!env.gesturesEnabledRef.current) return;
        g.orbitMouseDown = true;
        g.lastX = e.clientX;
        g.lastY = e.clientY;
        return;
    }
    if (e.button !== 0 || env.camRef.current.zoom <= PAN_MIN_ZOOM) return;
    g.mouseDown = true;
    g.mouseMoved = false;
    g.mouseOnMarker = onMarker;
    g.lastX = e.clientX;
    g.lastY = e.clientY;
    g.mouseStartX = e.clientX;
    g.mouseStartY = e.clientY;
}

export function onMouseMove(ctx: GestureCtx, e: MouseEvent): void {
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
    if (g.mouseOnMarker && !g.mouseMoved) {
        /* a press on a marker is a click until it has moved further than a shaky hand does; the
         * pan then catches up from where the press began */
        if (Math.hypot(e.clientX - g.mouseStartX, e.clientY - g.mouseStartY) <= DRAG_PX) return;
        g.mouseMoved = true;
        ctx.stage.classList.add('is-dragging');
        const held = document.activeElement;
        if (held instanceof HTMLElement && held.matches(MARKER_SELECTOR)) held.blur();
    }
    if (Math.hypot(dx, dy) > 2 && c.follow) c.follow = false;
    const clamped = env.clampPan(c.zoom, c.panX + dx, c.panY + dy);
    c.panX = clamped.panX;
    c.panY = clamped.panY;
    g.lastX = e.clientX;
    g.lastY = e.clientY;
    env.applyCameraDom();
}

export function onMouseUp(ctx: GestureCtx): void {
    const { g } = ctx;
    const env = ctx.env();
    if (g.orbitMouseDown) {
        g.orbitMouseDown = false;
    }
    if (g.mouseDown) {
        g.mouseDown = false;
        env.syncHudState();
        ctx.stage.classList.remove('is-dragging');
        /* a drag that began on a marker must not also press it (one on the bare map ends in its
         * click as before, which closes an open card) */
        if (g.mouseMoved && g.mouseOnMarker) swallowNextClick(ctx.stage);
        g.mouseMoved = false;
    }
}
