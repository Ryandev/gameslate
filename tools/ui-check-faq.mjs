/* The site's questions in a browser (docs/specs/site.md, SITE-32 to 34), part of the demo page check. */
import { checkPage } from './ui-check-site.mjs';

/** The questions (SITE-32 to 34): closed on arrival, opened by a press or a key, and by a link. */
export async function checkFaq(page, faqUrl, width, expect) {
    const at = `at ${width}px`;
    await page.goto(faqUrl);
    const open = () =>
        page.evaluate(() =>
            [...document.querySelectorAll('.faq details[open]')].map(
                d => d.querySelector('.answer').id,
            ),
        );
    const rows = page.locator('.faq summary');
    expect((await open()).length === 0, `SITE-32: ${at} opens with ${await open()} open`);
    expect((await rows.count()) >= 12, `SITE-32: ${at} has ${await rows.count()} questions`);
    const before = await rows.nth(4).boundingBox();
    await rows.nth(4).click({ position: { x: 5, y: 5 } });
    await rows.nth(5).focus();
    await page.keyboard.press('Enter');
    expect((await open()).length === 2, `SITE-32: ${at} two presses leave ${await open()} open`);
    const after = await rows.nth(4).boundingBox();
    expect(
        before.x === after.x && before.width === after.width && before.height === after.height,
        `SITE-33: ${at} opening one moves its row from ${JSON.stringify(before)} to ${JSON.stringify(after)}`,
    );
    const ring = await rows.nth(5).evaluate(e => window.getComputedStyle(e).outlineStyle);
    expect(ring === 'solid', `SITE-33: ${at} the question in focus has no ring (${ring})`);
    await page.evaluate(() => {
        for (const d of document.querySelectorAll('.faq details')) d.open = true;
    });
    await checkPage(page, width, 'faq/, all open', expect);
    await checkFaqLinks(page, faqUrl, at, expect);
}

const LAND_MS = 5000;
const POLL_MS = 100;

/* whether the question holding `id` is open, on the screen, and the page at rest: a new address while it
 * still scrolls to the first can be lost. Asked again and again from here, as a page with its scripts off
 * runs no waiting of its own */
async function landsOn(page, id) {
    let last;
    for (let waited = 0; waited < LAND_MS; waited += POLL_MS) {
        const seen = await page.evaluate(i => {
            const d = document.getElementById(i)?.closest('details');
            const top = d?.querySelector('summary').getBoundingClientRect().top ?? -1;
            return d?.open === true && top >= 0 && top < window.innerHeight ? top : null;
        }, id);
        if (seen !== null && seen === last) return true;
        last = seen;
        await page.waitForTimeout(POLL_MS);
    }
    return false;
}

/** A link to a question opens it in sight, on arrival and when the address changes (SITE-34). */
export async function checkFaqLinks(page, faqUrl, at, expect) {
    await page.goto('about:blank');
    await page.goto(`${faqUrl}#data`);
    expect(await landsOn(page, 'data'), `SITE-34: ${at} a link to #data doesn't open it in sight`);
    await page.goto(`${faqUrl}#mods`);
    expect(await landsOn(page, 'mods'), `SITE-34: ${at} a new address doesn't open #mods in sight`);
}
