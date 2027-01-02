/* Opens the demo's floor of made-up rooms for ui-check-map-closeup (docs/specs/map.md, MAP-620). */
import { performance } from 'node:perf_hooks';

export const FLOOR_NAME = 'Close Rooms';
/* one press's own wait: long enough for a slow page, short enough to look again in time */
const FLOOR_PRESS_MS = 2000;
/* and how long the floor may take to show from the start of its press */
const FLOOR_SHOWN_MS = 4000;

const buttonOf = (page, state) =>
    page.locator(`.map-floors button.fl-btn${state}`, { hasText: FLOOR_NAME }).first();

/* A press that lands on a slow page can still run out of time, and a second press on a floor picked goes
 * back to the player's own. So the floor is watched for while it is pressed: once it has shown, it is
 * never pressed again, though it went back by itself (`judgeFloorKept` says so then). */
async function pressFloor(page) {
    const shown = buttonOf(page, '.active')
        .waitFor({ timeout: FLOOR_SHOWN_MS })
        .then(
            () => true,
            () => false,
        );
    try {
        await buttonOf(page, ':not(.active)').click({ timeout: FLOOR_PRESS_MS });
    } catch (err) {
        /* Recovered where the press landed all the same */
        if (!(await shown)) throw err;
    }
}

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
            } else if ((await buttonOf(page, '.active').count()) === 0) {
                await pressFloor(page);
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

/** The name of the floor the Map shows, by its buttons or its dropdown; '' when neither is there. */
export const floorShown = page =>
    page.evaluate(() => {
        const select = document.querySelector('.map-floors select.fl-select');
        const active = document.querySelector('.map-floors button.fl-btn.active');
        return (select?.selectedOptions[0] ?? active)?.textContent?.trim() ?? '';
    });

/** The floor picked is still the one shown: the Map never leaves it by itself. */
export function judgeFloorKept(at, shown, expect) {
    expect(
        shown.includes(FLOOR_NAME),
        `${at}: the floor "${FLOOR_NAME}" was picked, and the Map went to "${shown}" by itself (MAP-620)`,
    );
}
