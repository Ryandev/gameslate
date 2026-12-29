import { afterEach, vi } from 'vitest';
import { PLACED_QUIET_MS } from '../gamepad/firstControl.js';

/*
 * A test that presses straight after a page placed the focus (a flow of several presses on real
 * timers) is a double press to the page, which holds the second (STEAMENTRY-27). This moves the
 * monotonic clock past that quiet time without a wait; fake timers do it by advancing instead.
 */
let skipped = 0;
let restore: (() => void) | null = null;

export function skipQuietTime(): void {
    if (restore === null) {
        const real = performance.now.bind(performance);
        const spy = vi.spyOn(performance, 'now').mockImplementation(() => real() + skipped);
        restore = () => spy.mockRestore();
    }
    skipped += PLACED_QUIET_MS + 1;
}

afterEach(() => {
    restore?.();
    restore = null;
    skipped = 0;
});
