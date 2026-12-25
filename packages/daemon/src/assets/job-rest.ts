import { monotonicMs } from '@gameslate/sources';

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
