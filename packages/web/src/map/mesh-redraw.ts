/* a pinch changes the canvas's size every frame: it is drawn again once the size has settled */
const SETTLED_MS = 150;

/**
 * Draws a canvas again whenever its last frame may be gone (MAP-599): the page seen again, the
 * canvas laid out at another size, and, by `soon`, on the next frame. Several asks in one frame
 * draw once. A browser may drop a drawn frame without a word, and nothing else redraws a map whose
 * player stands still.
 */
export function keepDrawn(
    canvas: HTMLCanvasElement,
    draw: () => void,
): { soon: () => void; stop: () => void } {
    let frame = 0;
    let settled: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(draw);
    };
    const onSeen = () => {
        if (document.visibilityState !== 'hidden') soon();
    };
    document.addEventListener('visibilitychange', onSeen);
    window.addEventListener('pageshow', onSeen);
    /* jsdom has no ResizeObserver (and lays nothing out); every browser the app supports has one */
    const sizes =
        typeof ResizeObserver === 'undefined'
            ? null
            : new ResizeObserver(() => {
                  clearTimeout(settled);
                  settled = setTimeout(soon, SETTLED_MS);
              });
    sizes?.observe(canvas);
    return {
        soon,
        stop: () => {
            cancelAnimationFrame(frame);
            clearTimeout(settled);
            document.removeEventListener('visibilitychange', onSeen);
            window.removeEventListener('pageshow', onSeen);
            sizes?.disconnect();
        },
    };
}
