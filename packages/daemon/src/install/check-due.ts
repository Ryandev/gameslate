/** A plugin update check is asked for at most once a day (PLUGINS-100, 107). */
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

/** Whether a check is due. `lastCheckAt` is when the last check ended, whatever its outcome
 * (kept in `plugin-update-state.json`, update-state.ts). A time ahead of the clock is due, not
 * fresh: a wrong clock must not silence the check for years. */
export function checkDue(lastCheckAt: number | null, nowMs: number): boolean {
    if (lastCheckAt === null || lastCheckAt > nowMs) return true;
    return nowMs - lastCheckAt >= CHECK_EVERY_MS;
}
