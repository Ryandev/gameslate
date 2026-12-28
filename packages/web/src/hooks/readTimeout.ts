/*
 * A read of the PC that never answers must not stop the page asking (SETTINGS-648): the two shared
 * reads (the plugins, the permissions) give up after this long, and the next poll asks again.
 */

const READ_TIMEOUT_MS = 30_000;

let timeoutMs = READ_TIMEOUT_MS;

/** A signal that aborts a read after the timeout. */
export const readSignal = (): AbortSignal => AbortSignal.timeout(timeoutMs);

/** For tests only: how long a read waits (the real wait is 30 seconds). Returns what restores it. */
export function setReadTimeoutForTest(ms: number): () => void {
    timeoutMs = ms;
    return () => {
        timeoutMs = READ_TIMEOUT_MS;
    };
}
