import fs from 'node:fs';

/* Windows keeps a folder busy for a moment after the program run from it exits (a handle not yet
 * closed, a virus scan), so removing it right away can fail with EPERM or EBUSY on a loaded
 * runner (#103). Retries for about 5 s, then throws what the last try threw. */
const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'ENOTEMPTY']);
export const REMOVE_TRIES = 20;
export const REMOVE_DELAY_MS = 250;

const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Removes `dir` and all in it; `rm` and `wait` are for the test. */
export function removeDir(dir, { rm = fs.rmSync, wait = pause } = {}) {
    for (let attempt = 1; ; attempt++) {
        try {
            rm(dir, { recursive: true, force: true });
            return;
        } catch (error) {
            /* Recovered: a folder still held by the program that just exited is let go of soon;
             * any other failure, or the last try, is thrown. */
            if (!RETRY_CODES.has(error?.code) || attempt >= REMOVE_TRIES) throw error;
            wait(REMOVE_DELAY_MS);
        }
    }
}
