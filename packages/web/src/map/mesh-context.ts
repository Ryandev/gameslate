/* a moment between canvases, so a device that keeps refusing isn't asked in a tight loop */
const NEW_CANVAS_AFTER_MS = 500;

/* this many contexts taken back within this time: the device won't let the Map keep one */
const LOSSES_MAX = 3;
const LOSSES_WITHIN_MS = 30_000;

/** Counts contexts taken back: true once there were too many in a short time to make another. */
export function lossCounter(): () => boolean {
    let losses: number[] = [];
    return () => {
        const now = performance.now();
        losses = [...losses.filter(at => now - at < LOSSES_WITHIN_MS), now];
        return losses.length >= LOSSES_MAX;
    };
}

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
