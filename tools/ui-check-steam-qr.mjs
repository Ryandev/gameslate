/*
 * STEAMENTRY-21 in the browser: the "Show QR code" pop-up opened by the keyboard is centred on the
 * whole screen, with its dim overlay over all of it, at 1280 x 800 (a Steam Deck) and 1920 x 1080 (a
 * TV), with the code large enough to scan across a room and every part of it on the screen, none of
 * it behind a scroll; in Chromium and WebKit. The judge is `qrSheetProblems`, tested in
 * `tests/ui-check-steam-qr.test.ts`. A run that never reached the pop-up fails, and says so.
 */

import { installMutedAudio } from './ui-check-muted-audio.mjs';
import { closeRouted } from './close-routed.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { openSettingsPage } from './ui-check-nav.mjs';

/* the least code, in px, that is scanned across a room: about a third of the screen's height */
const SIZES = [
    { name: '1280x800', width: 1280, height: 800, minQr: 280 },
    { name: '1920x1080', width: 1920, height: 1080, minQr: 380 },
];
const EDGE_PX = 8;
const CENTRE_PX = 3;
const STEP_MS = 10_000;
const SWITCH = 'Let other devices on this network connect';

const outside = (p, view) =>
    p.left < EDGE_PX ||
    p.top < EDGE_PX ||
    p.right > view.width - EDGE_PX ||
    p.bottom > view.height - EDGE_PX;
const at = p =>
    `${Math.round(p.left)},${Math.round(p.top)} to ${Math.round(p.right)},${Math.round(p.bottom)}`;

/* the overlay over all of the screen, the sheet in its middle */
function placeProblems(size, { view, backdrop: b, sheet: s }) {
    const problems = [];
    if (b.left > 1 || b.top > 1 || b.right < view.width - 1 || b.bottom < view.height - 1)
        problems.push(
            `${size.name}: the dim overlay covers ${at(b)} of ${view.width}x${view.height}, not all of it`,
        );
    const dx = (s.left + s.right) / 2 - view.width / 2;
    const dy = (s.top + s.bottom) / 2 - view.height / 2;
    if (Math.abs(dx) > CENTRE_PX || Math.abs(dy) > CENTRE_PX)
        problems.push(
            `${size.name}: the pop-up is ${Math.round(dx)} px across and ${Math.round(dy)} px down from the centre`,
        );
    if (s.scrollHeight > s.clientHeight + 1)
        problems.push(
            `${size.name}: the pop-up scrolls (${s.scrollHeight} px of ${s.clientHeight} px)`,
        );
    return problems;
}

/** What the pop-up measured: `view` ({ width, height }), `backdrop`, `sheet` ({ left, top, right,
 * bottom, scrollHeight, clientHeight }), `qr` ({ width, height }), `parts` ({ name, left, top, right,
 * bottom }) and whether the close button has the focus. Returns the problems, none when well. */
export function qrSheetProblems(size, m) {
    const problems = placeProblems(size, m);
    const code = Math.min(m.qr.width, m.qr.height);
    if (code < size.minQr)
        problems.push(`${size.name}: the code is ${Math.round(code)} px, under ${size.minQr} px`);
    for (const p of m.parts)
        if (outside(p, m.view))
            problems.push(
                `${size.name}: ${p.name} is not wholly on the screen (${at(p)} of ${m.view.width}x${m.view.height})`,
            );
    if (m.parts.length < 4)
        problems.push(
            `${size.name}: the check never met its subject: ${m.parts.length} parts found`,
        );
    if (!m.closeFocused) problems.push(`${size.name}: the close button is not in focus`);
    return problems;
}

/** Run in the page: the pop-up's boxes (it is there: the run waited for its code). */
function measureSheet() {
    const box = el => {
        const r = el.getBoundingClientRect();
        return {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
        };
    };
    const sheet = document.querySelector('.share-sheet');
    const close = sheet.querySelector('button[aria-label="Close"]');
    const copy = [...sheet.querySelectorAll('button')].find(b =>
        b.textContent.includes('Copy link'),
    );
    const named = [
        ['the title', sheet.querySelector('h2')],
        ['the close button', close],
        ['the code', sheet.querySelector('.share-qr')],
        ['the link', sheet.querySelector('.share-url')],
        ['the notice', sheet.querySelector('.share-security')],
        ['Copy link', copy],
    ];
    return {
        view: { width: window.innerWidth, height: window.innerHeight },
        backdrop: box(document.querySelector('.settings-backdrop')),
        sheet: {
            ...box(sheet),
            scrollHeight: sheet.scrollHeight,
            clientHeight: sheet.clientHeight,
        },
        qr: box(sheet.querySelector('.share-qr')),
        parts: named.filter(([, el]) => el).map(([name, el]) => ({ name, ...box(el) })),
        closeFocused: document.activeElement === close,
    };
}

async function reach(what, step) {
    try {
        await step();
    } catch (err) {
        throw new Error(
            `the steam-qr check never met its subject: ${what} was not reached (${err.message.split('\n')[0]})`,
        );
    }
}

async function measureSize(browser, { port, game }, size) {
    const ctx = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        deviceScaleFactor: 1,
    });
    /* the Steam entry's switches make a sound: none is made here (STEAMENTRY-22) */
    await ctx.addInitScript(installMutedAudio, '');
    try {
        ctx.setDefaultTimeout(STEP_MS);
        await seedSpoilers(ctx, spoilerPrefs([game], 'all'));
        const page = await ctx.newPage();
        await page.goto(`http://localhost:${port}/?steam`);
        await reach('the app', () => page.waitForSelector('[data-panel-tab="settings"]'));
        const card = await openSettingsPage(page, 'share');
        const share = card.locator('.share-section');
        const toggle = share.getByRole('switch', { name: SWITCH });
        await reach('the network switch', () => toggle.waitFor());
        const wasOn = (await toggle.getAttribute('aria-checked')) === 'true';
        if (!wasOn) await toggle.click();
        try {
            const show = share.getByRole('button', { name: /Show QR code/ });
            await reach('Show QR code', () => show.waitFor());
            /* by the keyboard: the focus on the button and Enter, as a pad's A does */
            await show.focus();
            await page.keyboard.press('Enter');
            await reach('the pop-up', () => page.waitForSelector('.share-sheet .share-qr'));
            await page.waitForTimeout(400);
            return await page.evaluate(measureSheet);
        } finally {
            await page.keyboard.press('Escape');
            if (!wasOn) await toggle.click();
        }
    } finally {
        await closeRouted(ctx);
    }
}

/** STEAMENTRY-21: the QR pop-up is centred and sized for the screen, at both sizes, in each engine. */
export async function checkSteamQr(engines, { game, port, expect }) {
    for (const [engine, browser] of Object.entries(engines)) {
        for (const size of SIZES) {
            const label = `${game}, the QR pop-up at ${size.name}, ${engine}`;
            try {
                const m = await measureSize(browser, { port, game }, size);
                const problems = qrSheetProblems(size, m);
                expect(label, problems.length === 0, problems.join('; '));
            } catch (err) {
                expect(label, false, err.message);
            }
        }
    }
}
