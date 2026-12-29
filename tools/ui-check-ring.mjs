/*
 * STEAMENTRY-03 in the browser: the focus ring of every control on Settings' home and on its Share,
 * Spoilers, Storage, Permissions and Plugins pages keeps 3:1 against what is behind it, in
 * Chromium and WebKit. Each control is focused in turn with the pad's `data-input`, so the ring
 * shows as it does after a controller's move; its outline and shadow colours and the backgrounds
 * behind it (outside the control, and inside it where the ring is drawn inside) are read from the
 * computed style, and `ui-check-ring-judge.mjs` judges the numbers. A run that measured no control
 * fails, and says so.
 */

import { closeRouted } from './close-routed.mjs';
import { openSettingsHome, openSettingsPage } from './ui-check-nav.mjs';
import { ringColours, ringProblems } from './ui-check-ring-judge.mjs';

const PAGES = [null, 'share', 'spoilers', 'storage', 'permissions', 'plugins'];

/** Every control of the page in the browser, focused in turn: its ring and what is behind it. Run
 * from its source text in the page, so it holds nothing from this module. */
function measureRings(pageName) {
    document.documentElement.dataset.input = 'pad';
    /* a colour's opacity as the browser reports it: rgba(…, a), color(srgb … / a), or opaque */
    const alpha = c => {
        const m = c.match(/^rgba\(.*,\s*([\d.]+)\)$/) ?? c.match(/\/\s*([\d.]+)\)$/);
        return m ? Number(m[1]) : c === 'transparent' ? 0 : 1;
    };
    /* the backgrounds from `start` up, to the first opaque one */
    const layersFrom = start => {
        const colours = [];
        for (let n = start; n; n = n.parentElement) {
            const c = window.getComputedStyle(n).backgroundColor;
            colours.push(c);
            if (alpha(c) >= 0.99) break;
        }
        return colours;
    };
    const found = [];
    const controls = document.querySelectorAll(
        '.settings-own a[href], .settings-own button:not([disabled]), .settings-own input:not([disabled]), .settings-own summary',
    );
    for (const el of controls) {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) continue;
        el.focus();
        if (document.activeElement !== el) continue;
        /* a choice's row draws the ring for its radio */
        const drawn = el.matches('input[type="radio"]') ? (el.closest('label') ?? el) : el;
        const s = window.getComputedStyle(drawn);
        const inside = Number.parseFloat(s.outlineOffset) < 0;
        found.push({
            name: `${pageName}: ${drawn.tagName.toLowerCase()}.${drawn.className} "${(drawn.textContent ?? '').trim().slice(0, 30)}"`,
            style: {
                outlineStyle: s.outlineStyle,
                outlineWidth: s.outlineWidth,
                outlineColor: s.outlineColor,
                boxShadow: s.boxShadow,
            },
            behind: [layersFrom(inside ? drawn : drawn.parentElement)],
        });
    }
    delete document.documentElement.dataset.input;
    return found;
}

async function measureEngine(browser, { port }) {
    const ctx = await browser.newContext({
        viewport: { width: 360, height: 780 },
        deviceScaleFactor: 2,
    });
    try {
        const page = await ctx.newPage();
        await page.goto(`http://localhost:${port}/`);
        await page.waitForSelector('[data-panel-tab]');
        const measured = [];
        for (const id of PAGES) {
            if (id === null) await openSettingsHome(page);
            else await openSettingsPage(page, id);
            await page.waitForTimeout(300);
            for (const m of await page.evaluate(measureRings, id ?? 'home'))
                measured.push({ name: m.name, ring: ringColours(m.style), behind: m.behind });
        }
        return measured;
    } finally {
        await closeRouted(ctx);
    }
}

/** STEAMENTRY-03: the ring's contrast on Settings' pages, in each engine given. */
export async function checkRing(engines, { game, port, expect }) {
    for (const [engine, browser] of Object.entries(engines)) {
        const label = `${game}, focus ring, ${engine}`;
        try {
            const problems = ringProblems(await measureEngine(browser, { port }));
            expect(label, problems.length === 0, problems.slice(0, 5).join('; '));
        } catch (err) {
            expect(label, false, err.message);
        }
    }
}
