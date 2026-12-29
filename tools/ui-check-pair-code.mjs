/*
 * STEAMENTRY-15 in the browser: in Settings → Share with another device, "Add a device" by the keyboard
 * brings up a pairing code, and its QR, its typed code and Done are wholly on the screen at 1280 x 800
 * (a Steam Deck) and on a 390 px phone, not clipped by the page or any box that scrolls, with Done in
 * focus and its ring drawn; in Chromium and WebKit. The judge is `pairCodeProblems`, tested in
 * `tests/ui-check-pair-code.test.ts`. A run that never reached the code fails, and says so.
 */

import { closeRouted } from './close-routed.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { openSettingsPage } from './ui-check-nav.mjs';

const SIZES = [
    { name: '1280x800', width: 1280, height: 800 },
    { name: '390x780 phone', width: 390, height: 780 },
];
const RING_PX = 3;
/* the last part of the block ends at least this far above the bottom of the window: flush on the edge is a failure */
const CLEAR_PX = 8;
const STEP_MS = 10_000;
const SWITCH = 'Let other devices on this network connect';

/** What of each part of the code is on screen, as the page measured it: `parts` are
 * `{ name, box, shown }` (shown: the part of its box not clipped by the window or an ancestor that
 * clips), `done` is Done's state. Returns the problems, none when all is well. */
export function pairCodeProblems(size, m) {
    const problems = [];
    for (const name of ['the QR', 'the typed code', 'Done']) {
        const p = m.parts.find(x => x.name === name);
        if (!p) {
            problems.push(`${size}: ${name} was not found`);
            continue;
        }
        if (name === 'Done' && p.box.bottom > m.viewHeight - CLEAR_PX)
            problems.push(
                `${size}: ${name} ends at ${p.box.bottom.toFixed(1)} of ${m.viewHeight}, not ${CLEAR_PX} px clear of the bottom of the window`,
            );
        const area = p.box.width * p.box.height;
        if (area <= 0) problems.push(`${size}: ${name} has no size`);
        else if (p.shown < area - 1)
            problems.push(
                `${size}: ${name} is ${Math.round((1 - p.shown / area) * 100)}% off screen (${Math.round(p.box.top)} to ${Math.round(p.box.bottom)} of ${m.viewHeight})`,
            );
    }
    if (!m.doneFocused) problems.push(`${size}: Done is not in focus`);
    else if (m.ring.style === 'none' || m.ring.width < RING_PX)
        problems.push(`${size}: Done has no ring (${m.ring.style} ${m.ring.width}px)`);
    return problems;
}

/** Run in the page: the three parts' boxes and how much of each is on screen. */
function measureCode() {
    const clipOf = el => {
        let clip = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
        for (let n = el.parentElement; n; n = n.parentElement) {
            const s = window.getComputedStyle(n);
            if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
            const r = n.getBoundingClientRect();
            clip = {
                left: Math.max(clip.left, r.left),
                top: Math.max(clip.top, r.top),
                right: Math.min(clip.right, r.right),
                bottom: Math.min(clip.bottom, r.bottom),
            };
        }
        return clip;
    };
    const part = (name, el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const c = clipOf(el);
        const w = Math.max(0, Math.min(r.right, c.right) - Math.max(r.left, c.left));
        const h = Math.max(0, Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top));
        return {
            name,
            box: { top: r.top, bottom: r.bottom, width: r.width, height: r.height },
            shown: w * h,
        };
    };
    const done = [...document.querySelectorAll('.pairing-code button')].find(
        b => b.textContent?.trim() === 'Done',
    );
    const s = done ? window.getComputedStyle(done) : null;
    return {
        viewHeight: window.innerHeight,
        parts: [
            part('the QR', document.querySelector('.pairing-code .share-qr')),
            part('the typed code', document.querySelector('.pairing-code .pairing-short-code')),
            part('Done', done),
        ].filter(Boolean),
        doneFocused: done !== undefined && document.activeElement === done,
        ring: {
            style: s?.outlineStyle ?? 'none',
            width: s && s.outlineStyle !== 'none' ? Number.parseFloat(s.outlineWidth) : 0,
        },
    };
}

async function reach(what, step) {
    try {
        await step();
    } catch (err) {
        throw new Error(
            `the pair-code check never met its subject: ${what} was not reached (${err.message.split('\n')[0]})`,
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
            const add = share.getByRole('button', { name: 'Add a device' });
            await reach('Add a device', () => add.waitFor());
            /* by the keyboard: the focus on the button and Enter, as a pad's A does */
            await add.focus();
            await page.keyboard.press('Enter');
            await reach('the pairing code', () => page.waitForSelector('.pairing-code .share-qr'));
            await page.waitForTimeout(400);
            return await page.evaluate(measureCode);
        } finally {
            if (!wasOn) await toggle.click();
        }
    } finally {
        await closeRouted(ctx);
    }
}

/** STEAMENTRY-15: the code is wholly on screen at both sizes, in each engine given. */
export async function checkPairCode(engines, { game, port, expect }) {
    for (const [engine, browser] of Object.entries(engines)) {
        for (const size of SIZES) {
            const label = `${game}, pairing code at ${size.name}, ${engine}`;
            try {
                const m = await measureSize(browser, { port, game }, size);
                const problems = pairCodeProblems(size.name, m);
                expect(label, problems.length === 0, problems.join('; '));
            } catch (err) {
                expect(label, false, err.message);
            }
        }
    }
}
