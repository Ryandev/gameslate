/** The "Get Mabel" popup of the Pages site (docs/specs/site.md, SITE-50, 51), part of ui-check-site.mjs and
 * ui-check-site-phone.mjs. */
import { closeWindow } from './ui-check-site-window.mjs';

const WAIT_MS = 5000;
const TOUCH_PX = 44;
const POPUP = 'dialog[open] article.get';

const opens = page =>
    page
        .locator(POPUP)
        .waitFor({ timeout: WAIT_MS })
        .then(() => true)
        /* Recovered: the check that asked says no popup opened */
        .catch(() => false);

/* what of the popup is out of its box or too small to press, and how its long line sits */
const lookOf = page =>
    page.evaluate(
        ([popup, touchPx]) => {
            const dialog = document.querySelector('dialog');
            const article = document.querySelector(popup);
            const box = article.getBoundingClientRect();
            const line = article.querySelector('code');
            const outer = dialog.getBoundingClientRect();
            const name = e => `${e.tagName} "${e.textContent.trim().slice(0, 30)}"`;
            return {
                off: [
                    ...(outer.left < 0 || outer.right > document.documentElement.clientWidth
                        ? ['the window']
                        : []),
                    ...[...article.querySelectorAll('*')]
                        .filter(e => {
                            const { left, right } = e.getBoundingClientRect();
                            return left < box.left - 1 || right > box.right + 1;
                        })
                        .map(name),
                    /* words wider than their own box, but for the line, whose box is meant to cut it */
                    ...[...article.querySelectorAll('h1, h2, h3, p, li, a, button')]
                        .filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)
                        .map(name),
                ],
                sideways: dialog.scrollWidth - dialog.clientWidth,
                small: [...dialog.querySelectorAll('a, button')]
                    .filter(e => {
                        const { width, height } = e.getBoundingClientRect();
                        return width < touchPx - 0.5 || height < touchPx - 0.5;
                    })
                    .map(name),
                lineRows: Math.round(
                    (line.getClientRects()[0].height - 30) /
                        parseFloat(window.getComputedStyle(line).lineHeight),
                ),
                lineScrolls: ['auto', 'scroll'].includes(window.getComputedStyle(line).overflowX),
                top: dialog.scrollTop,
            };
        },
        [POPUP, TOUCH_PX],
    );

/* the clipboard is one for the whole machine, so what is handed to it is noted, never read back */
const clipboard = (page, works) =>
    page.evaluate(ok => {
        window.copied = [];
        Object.defineProperty(window.navigator, 'clipboard', {
            configurable: true,
            value: {
                writeText: text => {
                    window.copied.push(text);
                    return ok ? Promise.resolve() : Promise.reject(new Error('refused'));
                },
            },
        });
    }, works);

async function checkCopy(page, at, expect) {
    const button = page.locator(`${POPUP} .line button`);
    const line = await page.locator(`${POPUP} code`).textContent();
    for (const [works, word] of [
        [true, 'Copied'],
        [false, 'Selected'],
    ]) {
        await clipboard(page, works);
        const before = await button.boundingBox();
        await button.click();
        const said = await page
            .locator(`${POPUP} .line button`, { hasText: word })
            .waitFor({ timeout: WAIT_MS })
            .then(() => true)
            /* Recovered: the line below says what the button read */
            .catch(() => false);
        expect(said, `SITE-51: ${at}: Copy reads "${await button.textContent()}", not "${word}"`);
        const got = await page.evaluate(() => [
            window.copied.join(),
            window.getSelection().toString(),
        ]);
        expect(got[0] === line, `SITE-51: ${at}: copied "${got[0]}"`);
        if (!works) expect(got[1] === line, `SITE-51: ${at}: marked "${got[1]}"`);
        const after = await button.boundingBox();
        expect(
            after.x === before.x && after.width === before.width,
            `SITE-51: ${at}: "${word}" moves the button`,
        );
    }
}

/** The popup from each of its three ways in, on the front page. */
export async function checkGet(page, at, expect) {
    const url = page.url();
    const ways = [
        ['the button', '#get'],
        ['the icon at the top', 'header a[href="#get"]'],
        ['the icon at the foot', 'footer a[href="#get"]'],
    ];
    for (const [name, selector] of ways) {
        await page.locator(selector).click();
        const opened = await opens(page);
        expect(opened, `SITE-51: ${at}: ${name} opens no popup`);
        if (!opened) return;
        if (selector === '#get') {
            const seen = await lookOf(page);
            expect(seen.off.length === 0, `SITE-50: ${at}: out of its box: ${seen.off}`);
            expect(seen.small.length === 0, `SITE-50: ${at}: under 44 px: ${seen.small}`);
            expect(
                seen.sideways <= 0 && seen.lineRows === 1 && seen.lineScrolls && seen.top === 0,
                `SITE-50: ${at}: the popup is ${JSON.stringify(seen)}`,
            );
            await checkCopy(page, at, expect);
        }
        const press = {
            '#get': () => page.keyboard.press('Escape'),
            'header a[href="#get"]': () => page.locator('dialog .x button').click(),
            'footer a[href="#get"]': () => page.goBack(),
        }[selector];
        const closed = await closeWindow(page, press);
        const back = await page.evaluate(
            s => document.activeElement === document.querySelector(s),
            selector,
        );
        expect(
            closed && back && page.url() === url,
            `SITE-51: ${at}: closed: ${closed}, focus back on ${name}: ${back}, at ${page.url()}`,
        );
    }
}

/** From another page of the site, whose icon leads to the front page with the popup open. */
export async function checkGetFrom(page, url, at, expect) {
    await page.goto(url);
    await page.locator('header a[href$="#get"]').click();
    const opened = await opens(page);
    expect(opened, `SITE-51: ${at}: the icon on ${url} opens no popup`);
    if (opened)
        expect(
            await closeWindow(page, () => page.keyboard.press('Escape')),
            `SITE-51: ${at}: the popup opened from ${url} doesn't close`,
        );
}
