/*
 * Mabel's page left open in this Windows' own Edge (docs/specs/windows.md, WINDOWS-29), and whether
 * it became the new one by itself after an update.
 */
import { chromium } from 'playwright';
import { openPluginPage } from './ui-check-nav.mjs';
import { askMabel, PAGE, waitFor } from './windows-path-mabel.mjs';

const OPEN_MS = 60_000;

/** The built files a page names, as the web app itself tells two builds apart (SHELL-67). */
const buildOf = page =>
    page.evaluate(() =>
        [...document.querySelectorAll('script[src], link[href]')]
            .map(element => element.getAttribute('src') ?? element.getAttribute('href'))
            .filter(name => name.startsWith('/assets/'))
            .sort()
            .join(','),
    );

/** Opens the page and leaves it open; `shot` keeps a picture of what it shows. */
export async function openPage(shotOf) {
    const browser = await chromium.launch({ channel: 'msedge' });
    /* one profile for the page and every tab opened beside it, as in a player's own browser */
    const profile = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await profile.newPage();
    const said = [];
    let loads = 0;
    page.on('load', () => (loads += 1));
    page.on('pageerror', error => said.push(error.message));
    await page.goto(PAGE, { waitUntil: 'load', timeout: OPEN_MS });
    await page.locator('#app > *').first().waitFor({ timeout: OPEN_MS });
    return {
        browser,
        profile,
        page,
        said,
        loads: () => loads,
        build: () => buildOf(page),
        words: () => page.locator('body').innerText(),
        shot: name => page.screenshot({ path: shotOf(name) }),
    };
}

/** What Settings → Plugins says on the page of each plugin named, read in a tab of its own, so the one
 * left open stays untouched. */
export async function wordsOfPlugins(browser, names) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(PAGE, { waitUntil: 'load', timeout: OPEN_MS });
    const words = [];
    for (const name of names) {
        const shown = await openPluginPage(page, name);
        words.push((await shown.innerText()).replace(/\s*\n\s*/g, ' | '));
    }
    await page.close();
    return words;
}

/** Waits until the open page runs the app Mabel now serves, with nobody touching it. */
export async function becomesTheNewPage(open, buildBefore, budgetMs) {
    const { build: served } = await askMabel('/api/app-build');
    if (served === buildBefore)
        throw new Error('both versions serve the same page, so nothing was seen of its reload');
    await waitFor(
        'the open page to become the new one by itself',
        async () => {
            try {
                return (await open.build()) === served;
            } catch {
                /* Recovered: the page is between two documents; asked again within the budget */
                return false;
            }
        },
        budgetMs,
    );
}
