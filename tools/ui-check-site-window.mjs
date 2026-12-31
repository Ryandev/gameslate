/* A game's window on the Pages site, opened and closed by every check that needs one. Closing it takes the
 * window's own step out of the history (SITE-45), and that Back lands after the window has gone: a check that
 * moves on before it crosses the next page load (net::ERR_ABORTED, 2026-12-31). */
const WAIT_MS = 5000;
const SLOW_BACK_MS = 300;
const SLOW_PAGE_MS = 600;

/** Presses Doom, the one game with pictures in the repository; false when no window comes. */
export async function openWindow(page) {
    await page.locator('.sys a[data-game="doom"]').click();
    return (
        page
            .locator('dialog[open] article.game')
            .waitFor({ timeout: WAIT_MS })
            .then(() => true)
            /* Recovered: the check that asked says no window opened */
            .catch(() => false)
    );
}

/** Closes it with `press`; true once it is gone, and its step with it. */
export async function closeWindow(page, press) {
    await press();
    return (
        page
            .waitForFunction(
                () => !document.querySelector('dialog[open]') && window.history.state === null,
                undefined,
                { timeout: WAIT_MS },
            )
            .then(() => true)
            /* Recovered: the check that asked says the window, or its step, stayed */
            .catch(() => false)
    );
}

/** From the next load on, the page's own Back lands late and every page after it later still, so the two cross
 * in a check that moves on too soon: it fails every time, not once in a while on a busy machine. */
export async function slowBack(page) {
    await page.addInitScript(ms => {
        const back = window.history.back.bind(window.history);
        window.history.back = () => window.setTimeout(back, ms);
    }, SLOW_BACK_MS);
    await page.route(/(\/|\.html)$/, async route => {
        if (route.request().isNavigationRequest())
            await new Promise(resolve => setTimeout(resolve, SLOW_PAGE_MS));
        await route.continue();
    });
}
