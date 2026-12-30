/* A request the PC didn't answer is asked again: soon at first (a reconnect, a waking tablet),
 * then every 15 s for as long as it is wanted. */
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000];
const LAST_DELAY_MS = 15_000;

/** How long to wait before asking again, after `failures` failed tries (1 for the first). */
export const retryDelayMs = (failures: number): number =>
    RETRY_DELAYS_MS[failures - 1] ?? LAST_DELAY_MS;
