/*
 * A guide added in the running app, with real page loads in Chromium and WebKit (docs/specs/guides.md):
 *   - GUIDES-20: on the screen it was added on, Mabel loads itself once, by itself, and the guide's
 *     site shows in its frame, from Settings as from any page; a second guide of that site loads
 *     nothing again
 *   - GUIDES-22: another open screen doesn't load; its guide page has a "Show it here" button of 44 px
 *     or more that isn't underlined, and a press shows the guide there
 * The demo's own daemon saves the guides and serves the policy; the site's name is one no network has
 * (`.invalid`), so the PC can't tell whether it may be framed, and its page is answered here. What was
 * saved is removed at the end, for the checks that share this demo.
 */
import path from 'node:path';

const TOUCH_PX = 44;
const LOAD_MS = 20_000;
/* room for a load that shouldn't come: a page's own load takes well under this */
const QUIET_MS = 1500;
const textOf = name => `the page of ${name}`;

async function openScreen(ctx, url) {
    const page = await ctx.newPage();
    const loads = { count: 0 };
    page.on('domcontentloaded', () => loads.count++);
    await page.goto(url);
    await page.waitForSelector('[data-add-guide]', { timeout: LOAD_MS });
    return { page, loads };
}

async function addGuide({ page }, address, name) {
    await page.click('[data-add-guide]');
    await page.getByLabel('Address').fill(address);
    await page.getByLabel('Name (optional)').fill(name);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
}

const isFramed = ({ page }, text) =>
    page
        .frameLocator('iframe.guide-frame')
        .getByText(text)
        .waitFor({ timeout: LOAD_MS })
        .then(
            () => true,
            () => false,
        );

async function checkOne(browser, { engine, url, label, expect, outDir }) {
    const site = `https://guide-${engine}.invalid`;
    const saved = [];
    const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } });
    await ctx.route(`${site}/**`, route => {
        const name = new URL(route.request().url()).pathname.slice(1);
        return route.fulfill({ contentType: 'text/html', body: `<p>${textOf(name)}</p>` });
    });
    ctx.on('response', async res => {
        if (res.request().method() !== 'POST' || !res.url().endsWith('/api/guides')) return;
        saved.push(res.request().postDataJSON().gameId);
    });
    try {
        const other = await openScreen(ctx, url);
        const mine = await openScreen(ctx, url);
        const first = [mine.loads.count, other.loads.count];
        expect(label, first.join() === '1,1', `the screens opened with ${first} loads, not 1 each`);

        await mine.page.click('[data-panel-tab="settings"]');
        await addGuide(mine, `${site}/first`, 'First guide');
        expect(label, await isFramed(mine, textOf('first')), 'the added guide is not in its frame');
        await mine.page.waitForTimeout(QUIET_MS);
        expect(label, mine.loads.count === 2, `adding made ${mine.loads.count - 1} loads, not 1`);
        const kept = await mine.page.evaluate(() =>
            window.sessionStorage.getItem('mabel.guideToShow'),
        );
        expect(label, kept === null, `the page still remembers the guide "${kept}" after its load`);

        await addGuide(mine, `${site}/second`, 'Second guide');
        expect(label, await isFramed(mine, textOf('second')), 'a second guide is not in its frame');
        await mine.page.waitForTimeout(QUIET_MS);
        expect(label, mine.loads.count === 2, 'a second guide of the same site loaded Mabel again');

        await other.page.getByRole('button', { name: 'First guide' }).click();
        const show = other.page.getByRole('button', { name: 'Show it here' });
        await show.waitFor({ timeout: LOAD_MS });
        expect(label, other.loads.count === 1, 'another open screen loaded itself');
        const drawn = await show.evaluate(el => ({
            height: el.getBoundingClientRect().height,
            line: window.getComputedStyle(el).textDecorationLine,
        }));
        expect(label, drawn.height >= TOUCH_PX, `"Show it here" is ${drawn.height} px tall`);
        expect(label, drawn.line === 'none', '"Show it here" is underlined');
        await other.page.screenshot({
            path: path.join(outDir, `demo-added-guide-${engine}.png`),
        });
        await show.click();
        expect(label, await isFramed(other, textOf('first')), '"Show it here" did not show it');
        expect(label, other.loads.count === 2, `it took ${other.loads.count - 1} loads, not 1`);
    } finally {
        await removeAll(ctx, url, saved[0], site);
        await ctx.close();
    }
}

async function removeAll(ctx, url, gameId, site) {
    if (gameId === undefined) return;
    const api = new URL('/api/guides', url).href;
    const { guides } = await (await ctx.request.get(api)).json();
    for (const guide of guides[gameId] ?? [])
        if (guide.url.startsWith(site))
            await ctx.request.post(`${api}/remove`, { data: { gameId, id: guide.id } });
}

export async function checkAddedGuide(engines, { url, expect, outDir }) {
    for (const [engine, browser] of Object.entries(engines)) {
        const label = `an added guide, ${engine}`;
        try {
            await checkOne(browser, { engine, url, label, expect, outDir });
        } catch (err) {
            expect(label, false, err.message);
        }
    }
}
