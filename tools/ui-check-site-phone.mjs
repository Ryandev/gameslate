/* The Pages site on a phone held upright (docs/specs/site.md, SITE-41 to 46), part of ui-check-site.mjs, or
 * by itself over any built copy of the site, in Chromium and WebKit at 360, 390 and 430 px:
 *
 *   node tools/ui-check-site-phone.mjs [folder, default packages/web/dist-demo]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { launchWebkit } from './demo-webkit.mjs';
import { serveFolder } from './ui-check-frames.mjs';

export const PHONE_PX = 760;
const NARROW = { width: 360, height: 740 };
const WAIT_MS = 5000;
/* as the browser rounds, and the space under the last line of a list */
const NEAR_PX = 2;
const LAST_LINE_PX = 40;
const PICTURE_KB = 300;
const SEEN_SHARE = 0.5;
/* the least WCAG 2.2 asks for (2.5.8); two such lines in a row share what is between them */
const FINGER_PX = 24;

const comes = (page, question, arg) =>
    page
        .waitForFunction(question, arg, { timeout: WAIT_MS })
        .then(() => true)
        /* Recovered: it did not come in time, and the check that asked says what was missing */
        .catch(() => false);

/* SITE-42: a screen before the tabs, every tab's picture is there, those off to the side too */
async function checkFetched(page, at, expect) {
    await page.evaluate(() => {
        const top = document.querySelector('.track').getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: top - 2 * window.innerHeight, behavior: 'instant' });
    });
    await comes(page, () => [...document.querySelectorAll('.track img')].every(i => i.complete));
    const late = await page.evaluate(() =>
        [...document.querySelectorAll('.track img')]
            .filter(i => !i.complete || i.naturalWidth === 0)
            .map(i => i.getAttribute('src')),
    );
    expect(late.length === 0, `SITE-42: ${at}: not fetched a screen before the tabs: ${late}`);
}

/* SITE-42: nothing a phone has to wait for */
async function checkWeight(page, at, expect) {
    const heavy = await page.evaluate(
        kb =>
            window.performance
                .getEntriesByType('resource')
                .filter(r => /\.(png|jpe?g|webp)$/.test(r.name) && r.decodedBodySize > kb * 1024)
                .map(r => `${r.name.split('/').pop()} ${Math.round(r.decodedBodySize / 1024)} KB`),
        PICTURE_KB,
    );
    expect(heavy.length === 0, `SITE-42: ${at}: pictures over ${PICTURE_KB} KB: ${heavy}`);
}

/* SITE-44: every tab's whole name is on the screen, from 360 px up */
async function checkBar(page, at, expect) {
    const cut = await page.evaluate(() =>
        [...document.querySelectorAll('.tabbar a')]
            .filter(a => {
                const { left, right } = a.getBoundingClientRect();
                return left < 0 || right > document.documentElement.clientWidth;
            })
            .map(a => a.textContent),
    );
    expect(cut.length === 0, `SITE-44: ${at}: tabs cut off or off the side: ${cut}`);
}

/* SITE-41: the page goes on right under the tab shown, and the tab pressed stays under the finger */
async function checkHeights(page, at, expect) {
    const links = page.locator('.tabbar a');
    for (let n = 0; n < (await links.count()); n += 1) {
        await links.nth(n).click();
        const fits = await comes(
            page,
            ([i, near]) => {
                const track = document.querySelector('.track');
                const tab = track.children[i];
                return (
                    Math.abs(tab.getBoundingClientRect().left) < near &&
                    Math.abs(
                        track.getBoundingClientRect().bottom -
                            tab.querySelector('figure').getBoundingClientRect().bottom,
                    ) < near
                );
            },
            [n, NEAR_PX],
        );
        const empty = await page.evaluate(i => {
            const track = document.querySelector('.track');
            const last = track.children[i].querySelector('figure').getBoundingClientRect().bottom;
            return Math.round(track.getBoundingClientRect().bottom - last);
        }, n);
        expect(fits, `SITE-41: ${at}: ${empty}px empty under tab ${n + 1}`);
    }
    for (const id of ['know', 'works', 'fix']) {
        const tab = page.locator(`.htabs [aria-controls="${id}"]`);
        await tab.evaluate(e => e.scrollIntoView({ block: 'start', behavior: 'instant' }));
        const top = () => tab.evaluate(e => e.getBoundingClientRect().top);
        const before = await top();
        await tab.click();
        const moved = Math.abs((await top()) - before);
        const gap = await page.evaluate(i => {
            const lines = [...document.getElementById(i).querySelectorAll('td, p')];
            const last = Math.max(...lines.map(l => l.getBoundingClientRect().bottom));
            return document.querySelector('.talk').getBoundingClientRect().top - last;
        }, id);
        expect(moved < NEAR_PX, `SITE-41: ${at}: a press on ${id} moves it ${moved}px`);
        expect(gap < LAST_LINE_PX, `SITE-41: ${at}: ${Math.round(gap)}px empty under ${id}`);
    }
}

/* SITE-43, 45 and 46, in Doom's window: the one game with pictures in the repository */
async function checkWindow(page, at, expect) {
    const url = page.url();
    await page.locator('.sys a[data-game="doom"]').click();
    const opened = await comes(page, () => document.querySelector('dialog[open] .gt'));
    expect(opened, `SITE-43: ${at}: Doom's window has no pictures`);
    if (!opened) return;
    const small = await page.evaluate(share => {
        const track = document.querySelector('dialog .gt');
        return [...track.querySelectorAll('.pg')].flatMap(p =>
            [...p.querySelectorAll('.dev')]
                .filter(d => d.getClientRects().length > 0)
                .map(d => [p.dataset.name || 'the game', d.offsetWidth, d.querySelector('img')])
                .filter(([, w, img]) => !img || w < track.clientWidth * share)
                .map(([name, w]) => `${name} ${w}px of ${track.clientWidth}`),
        );
    }, SEEN_SHARE);
    expect(small.length === 0, `SITE-43: ${at}: too small to see: ${small}`);
    const fingers = await page.evaluate(() =>
        [...document.querySelectorAll('dialog .partial summary')].map(s => {
            s.scrollIntoView({ block: 'center', behavior: 'instant' });
            const { left, top, height } = s.getBoundingClientRect();
            const hit = y => document.elementFromPoint(left + 20, y)?.closest('summary') === s;
            const mid = top + height / 2;
            let [up, down] = [mid, mid];
            while (hit(up - 1)) up -= 1;
            while (hit(down + 1)) down += 1;
            return down - up;
        }),
    );
    expect(
        fingers.length > 0 && Math.min(...fingers) >= FINGER_PX,
        `SITE-46: ${at}: "partly" lines are ${fingers.map(Math.round)}px to a finger`,
    );
    await page.goBack();
    const closed = await comes(page, () => !document.querySelector('dialog[open]'));
    expect(
        closed && page.url() === url,
        `SITE-45: ${at}: Back with a game open goes to ${page.url()}`,
    );
    if (!closed || page.url() !== url) return;
    await page.goForward();
    const again = await comes(page, () => document.querySelector('dialog[open] article.game'));
    expect(again, `SITE-45: ${at}: Forward, after Back closed a game, opens nothing`);
    await page.goBack();
    const shut = await comes(page, () => !document.querySelector('dialog[open]'));
    expect(shut, `SITE-45: ${at}: Back doesn't close a game that Forward opened`);
    /* closed by its button, it leaves no step behind */
    const steps = () => page.evaluate(() => window.history.state);
    await page.locator('.sys a[data-game="doom"]').click();
    await comes(page, () => document.querySelector('dialog[open]'));
    const inside = await steps();
    await page.locator('dialog .x button').click();
    const left = await comes(page, () => window.history.state === null);
    expect(inside !== null && left, `SITE-45: ${at}: the window's own step stays when it closes`);
}

/** The front page as it was opened, before anything has scrolled it. */
export async function checkPhone(page, at, expect) {
    await checkFetched(page, at, expect);
    await checkBar(page, at, expect);
    const size = page.viewportSize();
    await page.setViewportSize(NARROW);
    await checkBar(page, `${at}, made ${NARROW.width}px`, expect);
    await page.setViewportSize(size);
    await checkHeights(page, at, expect);
    await checkWindow(page, at, expect);
    await checkWeight(page, at, expect);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}

async function main(folder) {
    const failures = [];
    const expect = (ok, said) => {
        if (!ok) failures.push(said);
    };
    const server = await serveFolder(folder);
    try {
        for (const [engine, launch] of [
            ['chromium', () => chromium.launch()],
            ['webkit', () => launchWebkit(webkit)],
        ]) {
            const browser = await launch();
            for (const viewport of [
                NARROW,
                { width: 390, height: 844 },
                { width: 430, height: 932 },
            ]) {
                const context = await browser.newContext({
                    viewport,
                    hasTouch: true,
                    isMobile: true,
                });
                const page = await context.newPage();
                await page.goto(`http://127.0.0.1:${server.address().port}/`);
                await checkPhone(page, `${engine} at ${viewport.width}px`, expect);
                await context.close();
            }
            await browser.close();
        }
    } finally {
        server.close();
    }
    for (const f of failures) console.error(`FAIL ${f}`);
    console.log(failures.length === 0 ? 'phone: ok' : `phone: ${failures.length} failed`);
    process.exitCode = failures.length === 0 ? 0 : 1;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[1] === fileURLToPath(import.meta.url))
    await main(path.resolve(process.argv[2] ?? path.join(ROOT, 'packages/web/dist-demo')));
