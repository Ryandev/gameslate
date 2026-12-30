import { monotonicMs } from '@mabelguide/sources';

/** How long a builder rests after a part (MAP-86): as long as the part took, when gentle, and
 * not after the last one, which nothing follows (MAP-104). */
export function restMs(gentle: boolean, partsLeft: number, tookMs: number): number {
    return gentle && partsLeft > 0 ? tookMs : 0;
}

const REST_SLICE_MS = 100;

/** Rests for `ms`, ending early when the run is cancelled: a cancel waits one slice at most. */
export async function rest(ms: number, isCancelled: () => boolean): Promise<void> {
    const until = monotonicMs() + ms;
    while (!isCancelled()) {
        const left = until - monotonicMs();
        if (left <= 0) return;
        await new Promise(r => setTimeout(r, Math.min(left, REST_SLICE_MS)));
    }
}

/** The longest one rest lasts (MAP-322): a part of minutes is not followed by minutes of nothing. */
export const REST_CAP_MS = 5_000;

/**
 * Paces one builder's rests (MAP-322). A part owes a rest as long as it took (`restMs`); the rest
 * is paid at most `REST_CAP_MS` at a time, and what is still owed carries on to the rests after
 * the parts that follow, so the work-to-rest ratio of MAP-86 holds over the run. What is owed
 * when the last part ends is dropped: nothing follows it (MAP-104).
 */
export function restPacer(gentle: boolean): (partsLeft: number, tookMs: number) => number {
    let owedMs = 0;
    return (partsLeft, tookMs) => {
        owedMs += restMs(gentle, partsLeft, tookMs);
        const payMs = Math.min(owedMs, REST_CAP_MS);
        owedMs -= payMs;
        return payMs;
    };
}
