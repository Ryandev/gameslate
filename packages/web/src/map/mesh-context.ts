/* a moment between canvases, so a device that keeps refusing isn't asked in a tight loop */
const NEW_CANVAS_AFTER_MS = 500;

/**
 * Calls `lost` once the device has taken the canvas's graphics context back and the page is seen
 * again: a context made while the page is hidden is taken back too. Returns what stops the watch.
 */
export function whenContextLost(canvas: HTMLCanvasElement, lost: () => void): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onceSeen = () => {
        if (document.visibilityState === 'hidden') return;
        document.removeEventListener('visibilitychange', onceSeen);
        timer = setTimeout(lost, NEW_CANVAS_AFTER_MS);
    };
    const onLost = () => {
        document.addEventListener('visibilitychange', onceSeen);
        onceSeen();
    };
    canvas.addEventListener('webglcontextlost', onLost, { once: true });
    return () => {
        clearTimeout(timer);
        canvas.removeEventListener('webglcontextlost', onLost);
        document.removeEventListener('visibilitychange', onceSeen);
    };
}
