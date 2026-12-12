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
