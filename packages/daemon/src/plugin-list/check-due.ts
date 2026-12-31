/** The list is asked for at most once a day (PLUGINS-21). */
export const LIST_CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

/** Whether a check of the list is due. `lastCheckAt` is when the last check ended, whatever its
 * outcome (an expired or old list included: kept by the caller that schedules checks, in a file
 * of its own, never in `plugin-list-state.json`, which names only the kept list). A time ahead of
 * the clock is due, not fresh: a wrong clock must not silence the check for years. */
export function listCheckDue(lastCheckAt: number | null, nowMs: number): boolean {
    if (lastCheckAt === null || lastCheckAt > nowMs) return true;
    return nowMs - lastCheckAt >= LIST_CHECK_EVERY_MS;
}
