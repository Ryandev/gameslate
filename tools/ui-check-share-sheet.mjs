/*
 * SETTINGS-834 in the browser: Share's "Show QR code" pop-up draws its code as a square of at least
 * MIN_PX a side at every window it opens in (a phone on its side, upright, a Steam Deck), in Chromium and
 * WebKit; where the window is short the pop-up scrolls and the code does not shrink. The judge is
 * `shareQrProblems`, tested in `tests/ui-check-share-sheet.test.ts`. A run that never reached the code
 * fails, and says so. (The page is opened by its plain address, not as the Steam entry, so it makes no sound.)
 */

import { closeRouted } from './close-routed.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { openSettingsPage } from './ui-check-nav.mjs';

const SIZES = [
    { name: '932x430 phone on its side', width: 932, height: 430 },
    { name: '844x390 phone on its side', width: 844, height: 390 },
    { name: '667x375 phone on its side', width: 667, height: 375 },
    { name: '390x844 phone', width: 390, height: 844 },
    { name: '1280x800 Steam Deck', width: 1280, height: 800 },
];
/* 180 px of drawn square: the floor the pairing code already has (STEAMENTRY-15), about 2.4 px a
 * module of the up to 45 a link's code has, which a phone's camera reads from arm's length */
export const MIN_PX = 180;
const STEP_MS = 10_000;
const SWITCH = 'Let other devices on this network connect';

/** What the page measured of the code: `qr` ({ width, height } as drawn, or null when none was found)
 * and `sheet` ({ scrolls, reachable }: whether the pop-up scrolls, and whether the code can be scrolled
 * wholly into the window). Returns the problems, none when all is well. */
export function shareQrProblems(size, m) {
    if (m.qr === null) return [`${size}: the check never met its subject: no QR code was drawn`];
    const { width, height } = m.qr;
    const problems = [];
    if (width <= 0 || height <= 0)
        problems.push(`${size}: the code is ${width} x ${height} px, nothing to scan`);
    else if (Math.min(width, height) < MIN_PX)
        problems.push(
            `${size}: the code is ${width.toFixed(0)} x ${height.toFixed(0)} px, smaller than the ${MIN_PX} px that scans`,
        );
    if (width > 0 && height > 0 && Math.abs(width - height) > 1)
        problems.push(
            `${size}: the code is not square (${width.toFixed(0)} x ${height.toFixed(0)} px)`,
        );
    if (!m.sheet.reachable)
        problems.push(`${size}: the code cannot be scrolled wholly into the window`);
    return problems;
}

/** Run in the page: the code as drawn, and whether it can be got wholly on screen by scrolling the pop-up. */
function measureSheet() {
    const sheet = document.querySelector('.share-sheet');
    const qr = sheet?.querySelector('.share-qr');
    if (!sheet || !qr) return { qr: null, sheet: { scrolls: false, reachable: false } };
    const box = qr.getBoundingClientRect();
    /* Reachable: some scroll position of the sheet puts the code wholly in the window and in the sheet. Tried by hand, a pixel at a time, since WebKit's scrollIntoView leaves the sheet where it is for a 2 px overhang, and the end of the content is no test (the code sits at the top). */
    const sh = sheet.getBoundingClientRect();
    let reachable = false;
    for (let top = 0; top <= sheet.scrollHeight - sheet.clientHeight && !reachable; top += 1) {
        sheet.scrollTop = top;
        const after = qr.getBoundingClientRect();
        const inWindow = after.top >= -0.5 && after.bottom <= window.innerHeight + 0.5;
        const inSheet = after.top >= sh.top - 0.5 && after.bottom <= sh.bottom + 0.5;
        reachable = inWindow && inSheet;
    }
    sheet.scrollTop = 0;
    return {
        qr: { width: box.width, height: box.height },
        sheet: {
            scrolls: sheet.scrollHeight > sheet.clientHeight + 1,
            reachable,
        },
    };
}

async function reach(what, step) {
    try {
        await step();
    } catch (err) {
        throw new Error(
            `the share-sheet check never met its subject: ${what} was not reached (${err.message.split('\n')[0]})`,
        );
    }
}

async function measureSize(browser, { port, game }, size) {
    const ctx = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        deviceScaleFactor: 1,
    });
    try {
        ctx.setDefaultTimeout(STEP_MS);
        await seedSpoilers(ctx, spoilerPrefs([game], 'all'));
        const page = await ctx.newPage();
        await page.goto(`http://localhost:${port}/`);
        await reach('the app', () => page.waitForSelector('[data-panel-tab="settings"]'));
        const card = await openSettingsPage(page, 'share');
        const share = card.locator('.share-section');
        const toggle = share.getByRole('switch', { name: SWITCH });
        await reach('the network switch', () => toggle.waitFor());
        const wasOn = (await toggle.getAttribute('aria-checked')) === 'true';
        if (!wasOn) await toggle.click();
        try {
            const show = share.getByRole('button', { name: 'Show QR code' });
            await reach('Show QR code', () => show.waitFor());
            await show.click();
            await reach('the pop-up', () =>
                page.waitForSelector('.share-sheet .share-qr', { state: 'attached' }),
            );
            await page.waitForTimeout(400);
            return await page.evaluate(measureSheet);
        } finally {
            if (!wasOn) {
                await page.keyboard.press('Escape');
                await toggle.click();
            }
        }
    } finally {
        await closeRouted(ctx);
    }
}

/** SETTINGS-834: the code is a scannable square at every size, in each engine given. */
export async function checkShareSheet(engines, { game, port, expect }) {
    for (const [engine, browser] of Object.entries(engines)) {
        for (const size of SIZES) {
            const label = `${game}, Show QR code at ${size.name}, ${engine}`;
            try {
                const m = await measureSize(browser, { port, game }, size);
                const problems = shareQrProblems(size.name, m);
                expect(label, problems.length === 0, problems.join('; '));
            } catch (err) {
                expect(label, false, err.message);
            }
        }
    }
}
