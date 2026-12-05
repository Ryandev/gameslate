/**
 * Seqlock-style double-read helper (H4):
 * Reads frame counter before and after sampling structs so mid-frame mutations are discarded.
 */
export function seqlockSample<T>(
    readFrameCounter: () => number | null,
    readPayload: () => T | null,
    maxRetries = 2,
): { frame: number; value: T } | null {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const f1 = readFrameCounter();
        if (f1 === null) return null;
        const payload = readPayload();
        if (payload === null) return null;
        const f2 = readFrameCounter();
        if (f2 !== null && f1 === f2) {
            return { frame: f1, value: payload };
        }
    }
    return null;
}
