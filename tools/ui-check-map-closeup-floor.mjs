/* Opens the demo's floor of made-up rooms for ui-check-map-closeup (docs/specs/map.md, MAP-620). */
import { performance } from 'node:perf_hooks';

export const FLOOR_NAME = 'Close Rooms';
/* one press's own wait: long enough for a slow page, short enough to look again in time */
const FLOOR_PRESS_MS = 2000;
/* and how long the floor may take to show from the start of its press */
const FLOOR_SHOWN_MS = 4000;

const DROPDOWN = '.map-floors select.fl-select';
const BUTTON = '.map-floors button.fl-btn';
const named = (page, css) => page.locator(css, { hasText: FLOOR_NAME }).first();

/* The two ways to the floor: what is there once it is shown, and the press that picks it */
const byDropdown = page => ({
    shown: named(page, `${DROPDOWN} option:checked`),
    press: async () => {
        const timeout = FLOOR_PRESS_MS;
        const value = await named(page, `${DROPDOWN} option`).getAttribute('value', { timeout });
        await page.locator(DROPDOWN).selectOption(value, { timeout });
    },
});
const byButton = page => ({
    shown: named(page, `${BUTTON}.active`),
    press: () => named(page, `${BUTTON}:not(.active)`).click({ timeout: FLOOR_PRESS_MS }),
});

/* A press that lands on a slow page can still run out of time, and a second press on a floor picked goes
 * back to the player's own. So the floor is watched for while it is pressed: once it has shown, it is
 * never pressed again, though it went back by itself (`judgeFloorKept` says so then). */
async function pressFloor({ shown, press }) {
    if ((await shown.count()) > 0) return;
    const wasShown = shown.waitFor({ state: 'attached', timeout: FLOOR_SHOWN_MS }).then(
        () => true,
        () => false,
    );
    try {
        await press();
    } catch (err) {
        /* Recovered where the press landed all the same */
        if (!(await wasShown)) throw err;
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
            const isDropdown = (await page.locator(DROPDOWN).count()) > 0;
            await pressFloor(isDropdown ? byDropdown(page) : byButton(page));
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

/** The floor picked is the one shown: it was reached, and the Map hasn't left it by itself. */
export function judgeFloorKept(at, shown, expect) {
    expect(
        shown.includes(FLOOR_NAME),
        `${at}: the floor "${FLOOR_NAME}" was picked, and the Map shows "${shown}" (MAP-620)`,
    );
}

/** A whole run's floors: zoomed, and in Outline, where another floor draws and asks for nothing and would pass. */
export function judgeRunFloors(at, { floorKept, floorInOutline }, expect) {
    judgeFloorKept(at, floorKept, expect);
    judgeFloorKept(`${at}, in Outline`, floorInOutline, expect);
}
