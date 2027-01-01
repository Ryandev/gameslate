/*
 * The demo page's app alone over a whole window, for the pictures (tools/site-shots.mjs). Apart from the
 * script, which starts a server and a browser as it loads, so its order can be tested.
 */

/** How long a page that ran out of time gets to say what it shows. */
const SAY_MS = 10_000;
const MOST_TEXT = 1500;

/**
 * Tells the page where the app goes. The page takes that only once it listens, which it does after reading
 * `demo-data.json`, and a message sent before is lost for good (SITE-39): `data-stage` on its root says it listens
 * (packages/web/src/demo/stage.ts sets it as it starts to).
 */
export async function placeApp(page, size, timeout) {
    await page.locator('html[data-stage]').waitFor({ timeout });
    await page.evaluate(({ width, height }) => {
        const app = { left: 0, top: 0, width, height };
        const type = 'mabel-stage:layout';
        window.postMessage(
            { type, app, game: { ...app, width: 0, height: 0 } },
            window.location.origin,
        );
    }, size);
}

/* what the page is at and the words on it */
const pageSays = most => {
    const { stage, app, game } = document.documentElement.dataset;
    const words = (document.body.innerText ?? document.body.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    return `stage ${stage ?? 'not listening'}, app ${app ?? 'unknown'}, game ${game ?? 'unknown'}; it showed: ${words.slice(0, most) || 'no words'}`;
};

/** `wait`, whose failure says what the page showed at that moment (SITE-40). */
export async function sayingWhatShows(page, what, wait) {
    try {
        return await wait;
    } catch (e) {
        let timer;
        const late = new Promise(resolve => {
            timer = setTimeout(resolve, SAY_MS, `the page didn't answer in ${SAY_MS / 1000} s`);
        });
        /* Recovered: a page that is gone can't say, and the first failure is the one to report */
        const shown = await Promise.race([page.evaluate(pageSays, MOST_TEXT), late]).catch(
            gone => `the page couldn't be asked: ${gone}`,
        );
        clearTimeout(timer);
        throw new Error(`waited for ${what}: ${shown}`, { cause: e });
    }
}
