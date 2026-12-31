/*
 * A made-up controller for the browser checks, put in the page before its own scripts:
 * `__pad.press(button)` presses a button of the standard mapping (0 A, 1 B, 12 to 15 the D-pad).
 *
 * The page asks for the pads once a frame, and only while it is showing and has the focus. So a press
 * is held for exactly one of those readings, however long a frame takes, and the next reading finds it
 * let go. Held for a number of frames instead, it was a held direction on a busy computer: the page
 * moves again after 450 ms, and the focus went one row too far (2026-12-31).
 * No press is handed over while the page ignores one: for 500 ms after the window gains the focus
 * (STEAMENTRY-04) and 300 ms after the focus was placed (STEAMENTRY-28), by the page's own clock (#1218).
 */
export function plugInPad() {
    const WINDOW_QUIET_MS = 650;
    const FOCUS_QUIET_MS = 400;
    const BUTTONS = 17;
    let quietUntil = 0;
    let wanted = null;
    let lastReadHeld = false;
    const quietFor = ms => () => {
        quietUntil = Math.max(quietUntil, window.performance.now() + ms);
    };
    window.addEventListener('focus', quietFor(WINDOW_QUIET_MS));
    window.addEventListener('pageshow', quietFor(WINDOW_QUIET_MS));
    document.addEventListener('focusin', quietFor(FOCUS_QUIET_MS), true);
    navigator.getGamepads = () => {
        /* the page must see it let go between two presses, or the second is the first still held */
        const due = wanted !== null && !lastReadHeld && window.performance.now() >= quietUntil;
        const down = due ? wanted.button : null;
        lastReadHeld = due;
        if (due) {
            wanted.taken();
            wanted = null;
        }
        const buttons = Array.from({ length: BUTTONS }, (_, i) => ({
            pressed: i === down,
            touched: i === down,
            value: i === down ? 1 : 0,
        }));
        const pad = { index: 0, id: 'check', connected: true, mapping: 'standard' };
        return [{ ...pad, axes: [0, 0, 0, 0], buttons }, null, null, null];
    };
    const frames = async n => {
        for (let i = 0; i < n; i++) await new Promise(done => window.requestAnimationFrame(done));
    };
    window.__pad = {
        /** Resolves once the page has read the press and had three frames to answer it. */
        press: async button => {
            await new Promise(taken => {
                wanted = { button, taken };
            });
            await frames(3);
        },
    };
}
