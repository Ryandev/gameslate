/* Offline check of Settings → Uninstall GameSlate's cover (docs/specs/uninstall.md, UNINSTALL-04).
 * The cover only shows on the PC's own browser, so it is checked in a desktop window and in a
 * short one (a 1080p screen at 400% zoom), by mouse and keyboard:
 *   - from the tap on Uninstall ("it is starting.", the POST held open) it spans the window,
 *     whatever the page's scroll, and no click or key reaches the page under it;
 *   - on the last screen (stopped, with certificates: the longest) its first and last lines
 *     can be scrolled to.
 * The cover is a portal with fixed positioning: only a browser lays it out, and the unit tests
 * (UninstallSection.test.tsx) see only that it is in the document.
 *
 * The page's /api/uninstall is answered here, never by the demo daemon: the GET as a PC the
 * installer put GameSlate on, the POST as an uninstaller started. Nothing is uninstalled.
 * Screenshots land in `.harness/demo-uninstall-*.png`. */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSettingsHome } from './ui-check-nav.mjs';
/* the stubs are made through the page's own schemas, so a schema change fails here, by name,
 * rather than as a card that never draws (Node strips the file's types) */
import {
    UninstallPostResponseSchema,
    UninstallResponseSchema,
} from '../packages/sdk/src/uninstall.ts';

/* where ui-check-demo.mjs keeps its screenshots */
const OUT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.harness');

const WINDOWS = [
    { name: 'desktop', width: 1280, height: 800 },
    /* shorter than the last screen, so its scrolling is measured */
    { name: 'short', width: 480, height: 270 },
];

const INSTALLED_VIEW = UninstallResponseSchema.parse({
    here: true,
    install: { kind: 'installer', folder: 'C:\\Program Files\\GameSlate' },
    dataFolders: ['~\\.config\\gameslate', '~\\.local\\share\\gameslate', '~\\.cache\\gameslate'],
    movedFolders: [],
    certificates: true,
    started: false,
});
const STARTED = UninstallPostResponseSchema.parse({ kind: 'started' });

const STARTING = 'Uninstalling GameSlate: it is starting.';
const STOPPED = 'GameSlate has stopped';
/* the last screen's last line, with certificates */
const LAST_LINE = 'remove it from its trusted certificates.';
/* Tab presses: more than the cover could hold, so focus leaving it would show */
const TAB_PRESSES = 12;

/* a grid of points across the window, corners and edges included */
const GRID_STEPS = 4;
const gridPoints = ({ width, height }) => {
    const points = [];
    for (let i = 0; i <= GRID_STEPS; i++)
        for (let j = 0; j <= GRID_STEPS; j++)
            points.push({
                x: Math.min(width - 1, (width * i) / GRID_STEPS),
                y: Math.min(height - 1, (height * j) / GRID_STEPS),
            });
    return points;
};

/** Answers the page's /api/uninstall in place of the daemon, recording every POST's body; the
 * GET's answer waits for `answer`, the POST's for `release`. */
async function stubUninstall(page) {
    const posts = [];
    let answer = () => undefined;
    const answered = new Promise(resolve => (answer = resolve));
    let release = () => undefined;
    const released = new Promise(resolve => (release = resolve));
    await page.route('**/api/uninstall', async route => {
        const req = route.request();
        if (req.method() === 'GET') {
            await answered;
            return route.fulfill({ json: INSTALLED_VIEW }).catch(() => undefined);
        }
        if (req.method() !== 'POST') return route.fulfill({ status: 405, body: '' });
        posts.push(req.postData());
        await released;
        /* the context may have closed while the answer was held */
        await route.fulfill({ status: 202, json: STARTED }).catch(() => undefined);
    });
    return { posts, answer, release };
}

/** UNINSTALL-04 in Chrome and WebKit, in every window size; `expect(label, ok, message)`
 * records a failure, and a throw is that window's failure and leaves the run's other checks
 * going. */
export async function checkUninstallCovers(engines, port, expect) {
    const url = `http://localhost:${port}/`;
    for (const [engine, browser] of Object.entries(engines))
        for (const win of WINDOWS) {
            const label = `uninstall cover, ${engine}, ${win.name} window`;
            try {
                await checkInWindow(browser, { win, url, label, engine, expect });
            } catch (err) {
                expect(label, false, err.message);
            }
        }
}

/* A tap before the PC's answer opens the notice "try again in a moment", which goes by itself when
 * the answer comes (SETTINGS-424). The answer is held until the notice is seen, so which comes
 * first is never up to the machine's load. */
async function openQuestion(card, answer) {
    const row = card.getByRole('button', { name: 'Uninstall GameSlate', exact: true });
    const notice = card.getByRole('dialog', { name: 'Uninstall GameSlate', exact: true });
    await row.click();
    await notice.waitFor();
    answer();
    await notice.waitFor({ state: 'detached' });
    await row.click();
    return card.getByRole('dialog', { name: 'Uninstall GameSlate from this computer?' });
}

async function checkInWindow(browser, { win, url, label, engine, expect }) {
    const screen = { width: win.width, height: win.height };
    const ctx = await browser.newContext({ viewport: screen });
    try {
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        /* the page's own catch of a schema or fetch failure is a warning, not a page error */
        page.on('console', m => {
            if (m.type() === 'warning' && m.text().includes('[uninstall]')) errors.push(m.text());
        });
        const { posts, answer, release } = await stubUninstall(page);
        await page.goto(url);
        await page.waitForSelector('[data-panel-tab]');
        await openSettingsHome(page);
        /* Uninstall is a Danger zone row on Settings' list, no page of its own (SETTINGS-420) */
        const card = page.locator('.settings-page');
        /* the page shows the card alone, so it may not overflow: make it scroll, and scroll it a
         * little, so the cover is measured on a scrolled page (where a cover placed in the page's
         * flow would show) */
        await page.evaluate(() => {
            const scroller = document.querySelector('.settings-page');
            const room = document.createElement('div');
            room.style.cssText = 'flex: none; height: 3000px';
            scroller.append(room);
            scroller.scrollTop = 40;
        });
        const question = await openQuestion(card, answer);
        await question.getByRole('button', { name: 'Uninstall', exact: true }).click();
        const cover = page.locator('.uninstall-cover');
        await cover.getByText(STARTING).waitFor();
        const shot = phase =>
            page.screenshot({
                path: path.join(OUT_DIR, `demo-uninstall-${engine}-${win.name}-${phase}.png`),
            });
        await shot('starting');
        await checkSpans(page, screen, { label, expect });
        await checkTakesClicks(page, card, { label, expect });
        await checkTakesKeys(page, card, { label, expect });
        expect(
            label,
            posts.length === 1 && posts[0] === JSON.stringify({ keepData: true }),
            `the page sent ${JSON.stringify(posts)}, not one POST keeping the data`,
        );
        /* GameSlate stops answering: the last screen */
        await page.route('**/healthz', route => route.abort());
        release();
        await cover.getByText(STOPPED).waitFor();
        await checkSpans(page, screen, { label, expect });
        const overflows = await checkReachable(page, screen, { label, expect });
        if (win.name === 'short')
            expect(
                label,
                overflows,
                'the last screen fits the short window: its scrolling went unchecked',
            );
        await shot('stopped');
        expect(label, errors.length === 0, `page errors: ${errors.join(' | ')}`);
    } finally {
        await ctx.close();
    }
}

/* the cover's box is the window's, it is drawn whole (no see-through), the page under it was
 * scrolled, and the topmost thing at every point of the window is the cover */
async function checkSpans(page, screen, { label, expect }) {
    const s = await page.evaluate(points => {
        const el = document.querySelector('.uninstall-cover');
        const r = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        const bg = style.backgroundColor.match(/[\d.]+/g) ?? [];
        return {
            box: [r.left, r.top, r.right, r.bottom],
            window: [0, 0, window.innerWidth, window.innerHeight],
            missed: points.filter(p => !el.contains(document.elementFromPoint(p.x, p.y))),
            /* rgb() has three numbers and is opaque; rgba() names its alpha */
            drawn:
                style.opacity === '1' &&
                style.visibility === 'visible' &&
                (bg.length === 3 || (bg.length === 4 && bg[3] === '1')),
            paint: `${style.backgroundColor}, opacity ${style.opacity}, ${style.visibility}`,
            inBody: el.parentElement === document.body,
            /* the card is last in Settings: reaching it scrolled the page, so the cover is
             * measured on a scrolled page, where a cover placed in the page's flow shows */
            scrolled:
                window.scrollY > 0 ||
                [...document.querySelectorAll('body > :not(.uninstall-cover) *')].some(
                    n => n.scrollTop > 0,
                ),
        };
    }, gridPoints(screen));
    /* UNINSTALL-04 */
    expect(
        label,
        s.box.every((v, i) => Math.abs(v - s.window[i]) < 1),
        `the cover's box is ${s.box}, the window's ${s.window}`,
    );
    /* UNINSTALL-04 */
    expect(label, s.missed.length === 0, `something else is on top at ${JSON.stringify(s.missed)}`);
    /* UNINSTALL-04 */
    expect(label, s.drawn, `the page shows through the cover (${s.paint})`);
    expect(label, s.scrolled, "the page under the cover wasn't scrolled");
    expect(label, s.inBody, "the cover isn't drawn in the page's body");
}

/* The things under the cover a click must not reach, each counting its own clicks, with the
 * middle of its part in the window; the cover counts the clicks it takes, so a click that fired
 * nowhere can't pass for one it stopped. */
async function markUnder(page, selectors) {
    return page.evaluate(sels => {
        window.__clicksUnder = {};
        window.__coverClicks = 0;
        document
            .querySelector('.uninstall-cover')
            .addEventListener('click', () => (window.__coverClicks += 1));
        return sels.map(sel => {
            const el = document.querySelector(sel);
            if (!el) return { sel, shown: false };
            window.__clicksUnder[sel] = 0;
            el.addEventListener('click', () => (window.__clicksUnder[sel] += 1));
            const r = el.getBoundingClientRect();
            const left = Math.max(r.left, 0);
            const right = Math.min(r.right, window.innerWidth);
            const top = Math.max(r.top, 0);
            const bottom = Math.min(r.bottom, window.innerHeight);
            return {
                sel,
                shown: right > left && bottom > top,
                x: (left + right) / 2,
                y: (top + bottom) / 2,
            };
        });
    }, selectors);
}

/* clicks where the card and the bar's tabs sit reach none of them: the card stays open, the
 * page stays Settings */
async function checkTakesClicks(page, card, { label, expect }) {
    await card.evaluate(el => el.setAttribute('data-check-under', 'card'));
    const under = await markUnder(page, [
        '[data-check-under="card"]',
        '[data-panel-tab="settings"]',
        '[data-panel-tab]:not([data-panel-tab="settings"])',
    ]);
    let sent = 0;
    for (const u of under) {
        expect(label, u.shown, `${u.sel} isn't in the window to click under the cover`);
        if (!u.shown) continue;
        await page.mouse.click(u.x, u.y);
        sent += 1;
    }
    const clicks = await page.evaluate(() => ({
        under: window.__clicksUnder,
        cover: window.__coverClicks,
    }));
    /* UNINSTALL-04 */
    expect(
        label,
        Object.values(clicks.under).every(n => n === 0),
        `clicks on the cover reached the page under it: ${JSON.stringify(clicks.under)}`,
    );
    expect(label, clicks.cover === sent, `the cover took ${clicks.cover} of ${sent} clicks`);
    await expectCardOpen(card, { label, expect });
}

/* Tab can't leave the cover for the page, and Enter on whatever has the focus changes nothing */
async function checkTakesKeys(page, card, { label, expect }) {
    const outside = [];
    for (let i = 0; i < TAB_PRESSES; i++) {
        const where = await page.evaluate(() => {
            const a = document.activeElement;
            const cover = document.querySelector('.uninstall-cover');
            return a === null || a === document.body || cover.contains(a)
                ? null
                : a.outerHTML.slice(0, 80);
        });
        if (where !== null) outside.push(where);
        await page.keyboard.press('Tab');
    }
    /* UNINSTALL-04 */
    expect(label, outside.length === 0, `Tab reached the page under the cover: ${outside[0]}`);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expectCardOpen(card, { label, expect });
}

/* a click that reached a tab leaves Settings, and the card with it */
async function expectCardOpen(card, { label, expect }) {
    const shown = (await card.count()) === 0 ? 'gone' : 'shown';
    /* UNINSTALL-04 */
    expect(label, shown === 'shown', `the card under the cover is ${shown}`);
}

/* the last screen's first and last lines can each be scrolled into the window, by the mouse
 * wheel as a player would (a script's scrollTop moves even a box that won't scroll) */
const WHEEL_PX = 2000;
const WHEEL_SETTLE_MS = 300;
async function checkReachable(page, screen, { label, expect }) {
    const readLines = () =>
        page.evaluate(lastLine => {
            const cover = document.querySelector('.uninstall-cover');
            const paras = [...cover.querySelectorAll('.settings-plate p')];
            const first = paras[0];
            const last = paras.find(p => p.textContent?.includes(lastLine));
            return first && last
                ? {
                      top: first.getBoundingClientRect().top,
                      bottom: last.getBoundingClientRect().bottom,
                      overflows: cover.scrollHeight > cover.clientHeight,
                  }
                : null;
        }, LAST_LINE);
    await page.mouse.move(screen.width / 2, screen.height / 2);
    await page.mouse.wheel(0, -WHEEL_PX);
    await page.waitForTimeout(WHEEL_SETTLE_MS);
    const atTop = await readLines();
    expect(label, atTop !== null, "the last screen's first or certificate line isn't drawn");
    if (atTop === null) return false;
    await page.mouse.wheel(0, WHEEL_PX);
    await page.waitForTimeout(WHEEL_SETTLE_MS);
    const atBottom = await page.evaluate(lastLine => {
        const last = [...document.querySelectorAll('.uninstall-cover .settings-plate p')].find(p =>
            p.textContent?.includes(lastLine),
        );
        return last.getBoundingClientRect().bottom;
    }, LAST_LINE);
    /* UNINSTALL-04 */
    expect(
        label,
        atTop.top >= 0,
        `the last screen's first line sits ${-atTop.top}px above the window`,
    );
    /* UNINSTALL-04 */
    expect(
        label,
        atBottom <= screen.height,
        `the last screen's last line ends ${atBottom - screen.height}px below the window`,
    );
    return atTop.overflows;
}
