/** How long a target is kept in view while the page above it is still laying out. */
export const SETTLE_LIMIT_MS = 3000;
/** How long the target must stay put before the page counts as laid out. */
export const SETTLE_STABLE_MS = 400;
/** ...and over how many frames: on a slow machine one frame can take longer than SETTLE_STABLE_MS,
 * and a page that hasn't had a frame to move in hasn't shown it is still. */
export const SETTLE_STABLE_FRAMES = 5;

const USER_INPUTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

export interface SettleClock {
    now: () => number;
    frame: (run: () => void) => number;
    cancelFrame: (id: number) => void;
}

const browserClock: SettleClock = {
    now: () => performance.now(),
    frame: run => requestAnimationFrame(run),
    cancelFrame: id => cancelAnimationFrame(id),
};

/**
 * Brings `target` to the middle of its scroller, and again each time it moves while what's above
 * it is still filling in (REPORTS-25: Settings' sections grow after Details opens About, and one
 * scroll then left the problem's row thousands of pixels below the screen). Stops once the row
 * has stayed put, inside the viewport, for SETTLE_STABLE_MS and SETTLE_STABLE_FRAMES frames; or
 * after SETTLE_LIMIT_MS; or at the player's first scroll, tap or key, so it never fights them.
 * A row that sits still off screen is not settled, and is scrolled to again (REPORTS-42). Returns a function that stops it.
 */
export function settleIntoView(target: HTMLElement, clock: SettleClock = browserClock): () => void {
    const started = clock.now();
    let lastTop = Number.NaN;
    let stableSince = started;
    let stillFrames = 0;
    let frameId = 0;
    let stopped = false;
    const stop = () => {
        if (stopped) return;
        stopped = true;
        clock.cancelFrame(frameId);
        for (const kind of USER_INPUTS) window.removeEventListener(kind, stop, true);
    };
    const tick = () => {
        const at = clock.now();
        let rect = target.getBoundingClientRect();
        const offScreen = rect.top < 0 || rect.bottom > window.innerHeight;
        if (rect.top !== lastTop || offScreen) {
            const moved = rect.top !== lastTop;
            target.scrollIntoView({ block: 'center' });
            rect = target.getBoundingClientRect();
            if (!moved && rect.top === lastTop) {
                stillFrames++;
            } else {
                stableSince = at;
                stillFrames = 0;
            }
            lastTop = rect.top;
        } else {
            stillFrames++;
        }
        const onScreen = rect.top >= 0 && rect.bottom <= window.innerHeight;
        const still =
            onScreen && at - stableSince >= SETTLE_STABLE_MS && stillFrames >= SETTLE_STABLE_FRAMES;
        if (still || at - started >= SETTLE_LIMIT_MS) {
            stop();
            return;
        }
        frameId = clock.frame(tick);
    };
    for (const kind of USER_INPUTS) window.addEventListener(kind, stop, true);
    tick();
    return stop;
}
