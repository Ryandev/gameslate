/** How long a target is kept in view while the page above it is still laying out. */
export const SETTLE_LIMIT_MS = 3000;
/** How long the target must stay put before the page counts as laid out. */
export const SETTLE_STABLE_MS = 400;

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
 * has stayed put for SETTLE_STABLE_MS, after SETTLE_LIMIT_MS, or at the player's first scroll,
 * tap or key, so it never fights them. Returns a function that stops it.
 */
export function settleIntoView(target: HTMLElement, clock: SettleClock = browserClock): () => void {
    const started = clock.now();
    let lastTop = Number.NaN;
    let stableSince = started;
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
        const top = target.getBoundingClientRect().top;
        if (top !== lastTop) {
            target.scrollIntoView({ block: 'center' });
            lastTop = target.getBoundingClientRect().top;
            stableSince = at;
        }
        if (at - stableSince >= SETTLE_STABLE_MS || at - started >= SETTLE_LIMIT_MS) {
            stop();
            return;
        }
        frameId = clock.frame(tick);
    };
    for (const kind of USER_INPUTS) window.addEventListener(kind, stop, true);
    tick();
    return stop;
}
