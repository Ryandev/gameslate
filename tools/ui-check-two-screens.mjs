/*
 * Two screens on one PC, both on the Map of a place with several floors: a route one of them sets
 * draws on the other and moves its floor nowhere (MAP-602), and Follow brings either back to the
 * player's own floor, lit (MAP-601). In Chromium and WebKit, through the real daemon.
 */
import { FLOOR_LIST_GAMES } from './ui-check-floors.mjs';
import { openPanel } from './ui-check-nav.mjs';
import { IPAD_LANDSCAPE } from './ui-check-slots.mjs';
import { untilSo } from './ui-check-still.mjs';

const BANNER = '.trail-tag-label';
/* longer than the echo's round trip and the frame that would switch the floor */
const SETTLE_MS = 600;

const shownFloor = async page =>
    (await page.locator('.map-floors .fl-btn.active').innerText()).trim();
const followLit = page =>
    page.locator('.map-bar-bottom .tool-btn.active', { hasText: 'Follow' }).count();

async function openScreen(browser, url, ready) {
    const ctx = await browser.newContext({ viewport: IPAD_LANDSCAPE });
    const page = await ctx.newPage();
    await page.goto(url);
    await ready(page);
    await openPanel(page, 'Map');
    await page.waitForSelector('.map-floors .fl-btn.active');
    return { ctx, page };
}

/** Shows a floor the player isn't on that has a pin to route to, and says which. */
async function showFloorWithPins(page, own) {
    const names = await page.locator('.map-floors button.fl-btn').allInnerTexts();
    for (const name of names.map(n => n.trim()).filter(n => n !== own)) {
        await page.locator('.map-floors button.fl-btn', { hasText: name }).first().click();
        await page.waitForTimeout(SETTLE_MS);
        if ((await page.locator('.map-landmark').count()) > 0) return name;
    }
    return null;
}

async function checkFollow(page, { own, who, report }) {
    await page.locator('.map-bar-bottom .tool-btn', { hasText: 'Follow' }).click();
    await untilSo(async () => (await shownFloor(page)) === own && (await followLit(page)) === 1);
    await page.waitForTimeout(SETTLE_MS);
    const floor = await shownFloor(page);
    report(floor === own, `${who}: Follow left the Map on "${floor}", the player is on "${own}"`);
    report((await followLit(page)) === 1, `${who}: Follow isn't lit after it was tapped`);
}

export async function checkTwoScreens({ browser, engine, game, url, ready, expect }) {
    if (!(game in FLOOR_LIST_GAMES)) return;
    const report = (ok, msg) => expect(game, ok, `${engine} two screens: ${msg}`);
    const asker = await openScreen(browser, url, ready);
    const other = await openScreen(browser, url, ready);
    const own = await shownFloor(other.page);
    const floor = await showFloorWithPins(asker.page, own);
    report(floor !== null, 'no other floor with a pin, so nothing was checked');
    if (floor !== null) {
        await asker.page.locator('.map-landmark').first().dispatchEvent('click');
        await asker.page.click(".spot-popover button:has-text('Mark route')");
        await other.page.waitForSelector(BANNER);
        await other.page.waitForTimeout(SETTLE_MS);
        const there = await shownFloor(other.page);
        report(there === own, `the other screen went from "${own}" to "${there}"`);
        const here = await shownFloor(asker.page);
        report(here === floor, `the screen that asked shows "${here}", not "${floor}"`);
        await checkFollow(asker.page, { own, who: 'the screen that asked', report });
        /* the banner's tap goes there, and Follow comes back */
        await other.page.click(BANNER);
        await other.page.waitForTimeout(SETTLE_MS);
        const tapped = await shownFloor(other.page);
        report(tapped === floor, `the banner's tap shows "${tapped}", not "${floor}"`);
        await checkFollow(other.page, { own, who: 'the other screen', report });
        /* the PC holds the route: the checks after this one start without it */
        await asker.page.click('button[aria-label="Clear route"]');
        await other.page.waitForSelector(BANNER, { state: 'detached' });
    }
    await asker.ctx.close();
    await other.ctx.close();
}
