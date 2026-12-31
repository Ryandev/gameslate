/* Opens the demo's floor of made-up rooms for ui-check-map-closeup (docs/specs/map.md, MAP-620). */
import { performance } from 'node:perf_hooks';

export const FLOOR_NAME = 'Close Rooms';
/* one press's own wait: long enough for a slow page, short enough to look again in time */
const FLOOR_PRESS_MS = 2000;

/**
 * Picks the floor by its name, from the buttons or from the dropdown they become when they don't fit
 * (MAP-16). At the first look neither may be on the page yet, and one may become the other, so each
 * try looks again: one look, then a wait for a button that never came, held a run for two minutes
 * and failed it.
 */
export async function pickCloseRooms(page, waitMs, now = () => performance.now()) {
    const end = now() + waitMs;
    let last;
    do {
        try {
            const select = page.locator('.map-floors select.fl-select');
            if (await select.count()) {
                const value = await select
                    .locator('option', { hasText: FLOOR_NAME })
                    .first()
                    .getAttribute('value', { timeout: FLOOR_PRESS_MS });
                await select.selectOption(value, { timeout: FLOOR_PRESS_MS });
            } else {
                await page
                    .locator('.map-floors button.fl-btn', { hasText: FLOOR_NAME })
                    .first()
                    .click({ timeout: FLOOR_PRESS_MS });
            }
            return;
        } catch (err) {
            /* Recovered by looking again until the time is up, then thrown below */
            last = err;
        }
    } while (now() < end);
    throw new Error(
        `the floor "${FLOOR_NAME}" could not be picked from its buttons or its dropdown`,
        {
            cause: last,
        },
    );
}
