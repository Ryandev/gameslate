/*
 * The core's two clocks. Durations, intervals, deadlines and budgets are kept on the monotonic
 * clock: WSL steps the wall clock about 3.6 s every 36 s, which ran a sample's budget out after
 * 63 ms (NETCMD-07, 2026-12-17). The wall clock is only for a time of day: a timestamp shown or
 * stored, a run folder's name. ESLint flags Date.now anywhere else in the sources, daemon and
 * drive.
 */

/** Milliseconds on the monotonic clock, for how long something took or how long is left. */
export const monotonicMs = (): number => performance.now();

/** Milliseconds since the epoch, for a time of day: a timestamp shown or stored, never a
 * duration. */
export const wallClockMs = (): number => Date.now();

/** Whether `ms` have passed on the monotonic clock since this was called. */
export function deadlineIn(ms: number): () => boolean {
    const at = monotonicMs() + ms;
    return () => monotonicMs() > at;
}
