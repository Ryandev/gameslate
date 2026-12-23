/*
 * Whether this device draws the shaded ground fast enough to move with the player (MAP-92). A
 * browser with no graphics card still offers WebGL2, drawn by the processor: about six stuttering
 * frames a second where the plain SVG map runs at sixty.
 */

/** A draw faster than this clears the device for that size. */
const SLOW_DRAW_MS = 50;
/** This many slow draws and never a fast one: too slow. A page starting up draws several slowly on
 * a good card too, so it takes more than the first few. */
const SLOW_DRAWS = 12;
/** A canvas this much bigger than the one cleared (a zoom) is timed again. */
const BIGGER = 1.25;

/** The verdict on this device, kept while the page is open: each floor is a new drawing, and would
 * stutter through its slow draws again. */
export const device = { tooSlow: false };

export interface DrawSpeed {
    /** the biggest canvas a fast draw has cleared, in device pixels */
    cleared: number;
    /** slow draws since, one after the other */
    slow: number;
}

export const newDrawSpeed = (): DrawSpeed => ({ cleared: 0, slow: 0 });

/** Whether a draw of this size is to be timed. Timing waits for the card, so it stops at the first
 * fast one. */
export const isTimed = (speed: DrawSpeed, pixels: number): boolean =>
    pixels > speed.cleared * BIGGER;

/** Notes how long a timed draw took, and says whether the device is too slow. */
export function isTooSlow(speed: DrawSpeed, pixels: number, ms: number): boolean {
    if (ms <= SLOW_DRAW_MS) {
        speed.cleared = pixels;
        speed.slow = 0;
        return false;
    }
    speed.slow++;
    return speed.slow >= SLOW_DRAWS;
}
