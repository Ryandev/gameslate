import type { GestureCtx, GestureEnv } from './useMapGestures.js';
import { CONTROL_SELECTOR, MARKER_SELECTOR, closestFromEvent } from './stageTargets.js';

/*
 * The map's zoom beside its button (MAP-43): the wheel or a trackpad (its pinch is a wheel event
 * with ctrlKey), a double-click (a double-tap's twin, for one pointer), and + and − while the map
 * has the keyboard focus. Pinch on a touch screen is useMapGestures' own.
 */

export const MIN_ZOOM = 1;
/** As close as any floor goes, on any page (MAP-634). */
export const MAX_ZOOM = 8;
export const zoomWithin = (zoom: number): number => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
/** Whether the whole map is shown: Follow, which pulls the map to the player, ends there. */
export const isWholeMap = (zoom: number): boolean => zoom <= MIN_ZOOM + 0.001;
/** A double-tap or double-click zooms in to this; on a map zoomed past TOGGLE_OUT_ABOVE, back to 1. */
export const DOUBLE_TAP_ZOOM = 2.35;
const TOGGLE_OUT_ABOVE = 1.3;
/** One press of the + or − key. */
export const KEY_ZOOM_STEP = 1.35;
/* One wheel event zooms by e^(-deltaY px / its scale), at most WHEEL_MAX_STEP either way. A
 * mouse's notch (about 100 px, or 3 lines) is the whole step, so a trackpad's two-finger scroll,
 * a stream of smaller deltas, zooms in proportion. A trackpad pinch (ctrlKey) sends deltas of a
 * few px, so it takes a scale of its own, or a whole pinch would barely zoom. */
const WHEEL_MAX_STEP = 1.18;
const NOTCH_PX = 100;
const SCROLL_PX_PER_E = NOTCH_PX / Math.log(WHEEL_MAX_STEP);
const PINCH_PX_PER_E = 100;
const LINE_PX = NOTCH_PX / 3;
const PAGE_PX = 800;

const OVERLAY_SELECTOR = '.panel-config-pop, .spot-popover';

/** In to DOUBLE_TAP_ZOOM about the point, or back to the whole map when already zoomed in. */
export function toggleZoomAt(env: GestureEnv, clientX: number, clientY: number): void {
    const target = env.camRef.current.zoom > TOGGLE_OUT_ABOVE ? 1 : DOUBLE_TAP_ZOOM;
    env.zoomAroundPointRef.current(target, clientX, clientY);
}

/** The zoom factor one wheel event asks for (deltaY in its deltaMode's units). */
export function wheelZoomFactor(e: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey'>): number {
    const px = e.deltaY * (e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? PAGE_PX : 1);
    const factor = Math.exp(-px / (e.ctrlKey ? PINCH_PX_PER_E : SCROLL_PX_PER_E));
    return Math.max(1 / WHEEL_MAX_STEP, Math.min(WHEEL_MAX_STEP, factor));
}

export function onWheel(ctx: GestureCtx, e: WheelEvent): void {
    const env = ctx.env();
    if (closestFromEvent(e, OVERLAY_SELECTOR)) return;
    const from = env.camRef.current.zoom;
    const to = zoomWithin(from * wheelZoomFactor(e));
    /* at a limit the wheel scrolls the page (the demo page's), rather than being held by the map */
    if (Math.abs(to - from) < 1e-6) return;
    e.preventDefault();
    env.zoomAroundPointRef.current(to, e.clientX, e.clientY);
}

export function onDoubleClick(ctx: GestureCtx, e: MouseEvent): void {
    if (closestFromEvent(e, `${CONTROL_SELECTOR}, ${OVERLAY_SELECTOR}, ${MARKER_SELECTOR}`)) return;
    toggleZoomAt(ctx.env(), e.clientX, e.clientY);
}

/* + is "=" unshifted on most layouts, and − "_" shifted: either key of the pair zooms */
const KEY_FACTOR: ReadonlyMap<string, number> = new Map([
    ['+', KEY_ZOOM_STEP],
    ['=', KEY_ZOOM_STEP],
    ['-', 1 / KEY_ZOOM_STEP],
    ['_', 1 / KEY_ZOOM_STEP],
]);

/** + and − zoom about the map's centre; never while typing (a note) or with Ctrl, Alt or Meta,
 * which are the browser's own page zoom. */
export function onZoomKey(ctx: GestureCtx, e: KeyboardEvent): void {
    const factor = KEY_FACTOR.get(e.key);
    if (factor === undefined || e.ctrlKey || e.altKey || e.metaKey) return;
    /* a card's or the options' own controls keep their keys, as they keep a double-click */
    if (closestFromEvent(e, `input, textarea, select, [contenteditable], ${OVERLAY_SELECTOR}`))
        return;
    e.preventDefault();
    const env = ctx.env();
    env.zoomAroundPointRef.current(env.camRef.current.zoom * factor);
}
