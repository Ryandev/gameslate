/* What a tap or press on the map stage leaves to itself: the controls drawn over the map (floor
 * buttons, the floor dropdown, Note, the tools), which the stage's own gestures must not take. */

/** Anything the player operates directly; the stage's tap, pan and long-press skip it. */
export const CONTROL_SELECTOR = 'button, input, textarea, select, a';

/** The nearest ancestor of the event's target matching selector (null for non-element targets). */
export function closestFromEvent(
    e: { target: EventTarget | null },
    selector: string,
): Element | null {
    return e.target instanceof Element ? e.target.closest(selector) : null;
}

/** The map's markers (landmarks, pins): buttons laid over the map, which a drag may start on. */
export const MARKER_SELECTOR = '.map-landmark';
/** A press that moves this far is a drag, not a click. */
export const DRAG_PX = 4;

/** The click that ends a drag must not press what the drag began on. If none follows (the
 * release was elsewhere), a later click is not eaten. */
export function swallowNextClick(stage: HTMLElement): void {
    const swallow = (e: Event): void => e.stopPropagation();
    stage.addEventListener('click', swallow, { capture: true, once: true });
    window.setTimeout(() => stage.removeEventListener('click', swallow, true), 50);
}
