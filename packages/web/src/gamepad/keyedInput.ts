/*
 * Whether the player last worked the page by keyboard or controller rather than by touch or mouse
 * (STEAMENTRY-14): a page that opens, or a code that appears, then puts the focus (and its ring) on
 * the control the player will want, where for a finger or a pointer it would only add an outline.
 * A key press says so (a controller's moves arrive as key presses, `usePad.ts`; its A, a press with
 * no key, is told by `data-input`); a touch or a mouse press says otherwise.
 */

let keyed = false;

if (typeof window !== 'undefined') {
    window.addEventListener('keydown', () => (keyed = true), true);
    for (const type of ['pointerdown', 'mousedown', 'touchstart'])
        window.addEventListener(type, () => (keyed = false), true);
}

/** True when the last thing the player did was a key or a controller's move. */
export const usedKeys = (): boolean => keyed || document.documentElement.dataset.input === 'pad';
