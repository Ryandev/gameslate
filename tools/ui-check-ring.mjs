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
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { openSettingsHome, openSettingsPage } from './ui-check-nav.mjs';
import {
    ringColours,
    ringOverlapProblems,
    ringProblems,
    ringReach,
} from './ui-check-ring-judge.mjs';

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
    const rectOf = r => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    /* the words of the line a control stands in (a paragraph, a list item, a banner), apart from its
     * own row: a control that stands on a line of its own has no neighbours, and a ring inside its
     * own row covers none of the words of another */
    const textsAround = own => {
        const around = own.parentElement?.closest(
            'p, li, .no-game, .unsupported-game, .consent-banner',
        );
        const texts = [];
        if (!around) return texts;
        const walker = document.createTreeWalker(around, 4 /* NodeFilter.SHOW_TEXT */);
        for (let t = walker.nextNode(); t; t = walker.nextNode()) {
            if (!(t.textContent ?? '').trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(t);
            for (const r of range.getClientRects())
                texts.push({ ...rectOf(r), own: own.contains(t) });
        }
        return texts;
    };
    const found = [];
    const controls = document.querySelectorAll(
        '[data-banners] a[href], [data-banners] button:not([disabled]), .no-game-steps a[href], .no-game-steps button:not([disabled]), .settings-own a[href], .settings-own button:not([disabled]), .settings-own input:not([disabled]), .settings-own summary',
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
        const texts = textsAround(drawn);
        const spread = s.boxShadow.includes('inset')
            ? 0
            : Number.parseFloat((s.boxShadow.match(/-?[\d.]+px/g) ?? [])[3] ?? '0');
        found.push({
            box: rectOf(drawn.getBoundingClientRect()),
            outline: {
                offset: Number.parseFloat(s.outlineOffset),
                width: s.outlineStyle === 'none' ? 0 : Number.parseFloat(s.outlineWidth),
                spread,
            },
            texts,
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

/* a step that waits is short: a page that does not come is a failure with its reason, not a
 * two-minute timeout */
const STEP_MS = 10_000;

/** What stands over the app, named for a failure message: a dialog or a backdrop with its classes. */
function overlays() {
    return [
        ...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [class*="backdrop"]'),
    ].map(el => `${el.tagName.toLowerCase()}.${String(el.className).trim().replace(/\s+/g, '.')}`);
}

/** Runs one step of reaching a page; if it fails, says what stood over the app. */
async function reach(page, what, step) {
    try {
        await step();
    } catch (err) {
        const over = await page.evaluate(overlays).catch(() => []);
        const named = over.length > 0 ? `; over the app: ${over.join(', ')}` : '';
        throw new Error(
            `the ring check never met its subject: ${what} was not reached (${err.message.split('\n')[0]})${named}`,
        );
    }
}

/* the PC says no game runs: its hello is rewritten, the game's state and events held back and the
 * consent's lists emptied, so the no-game page and its games-list link are on the page */
async function showNoGame(page) {
    await page.routeWebSocket('**/ws', ws => {
        const server = ws.connectToServer();
        server.onMessage(m => {
            if (typeof m !== 'string') return ws.send(m);
            const msg = JSON.parse(m);
            if (msg.type === 'hello')
                return ws.send(JSON.stringify({ ...msg, activeGameId: null, lastSession: null }));
            if (msg.type === 'consent:state')
                return ws.send(
                    JSON.stringify({ ...msg, prompts: [], waiting: [], reading: [], paused: [] }),
                );
            if (!/^(state:|event)/.test(msg.type)) ws.send(m);
        });
        ws.onMessage(m => server.send(m));
    });
}

/** One page's measures, the judge's inputs; the banner's link must be among them when asked. */
async function measurePage(page, what, id) {
    await page.waitForTimeout(300);
    const here = await page.evaluate(measureRings, id ?? 'home');
    /* a page with no control measured is no page measured */
    if (here.length === 0)
        throw new Error(`the ring check never met its subject: ${what} had no control to focus`);
    return here;
}

async function measureEngine(browser, { port, game }) {
    const ctx = await browser.newContext({
        viewport: { width: 360, height: 780 },
        deviceScaleFactor: 2,
    });
    try {
        ctx.setDefaultTimeout(STEP_MS);
        /* the first-open spoiler question stands over a browser with nothing saved: answered, as the
         * other checks' browsers are (demo-spoilers.mjs) */
        await seedSpoilers(ctx, spoilerPrefs([game], 'all'));
        const all = [];
        const page = await ctx.newPage();
        await page.goto(`http://localhost:${port}/`);
        await reach(page, 'the app', () => page.waitForSelector('[data-panel-tab="settings"]'));
        for (const id of PAGES) {
            const what = `Settings ${id ?? 'home'}`;
            await reach(page, what, () =>
                id === null ? openSettingsHome(page) : openSettingsPage(page, id),
            );
            all.push(...(await measurePage(page, what, id)));
        }
        /* a second page with no game: its games-list link, on a line of its own under a question
         * (SHELL-77), is measured with the question open, and then Settings over it */
        const bare = await ctx.newPage();
        await showNoGame(bare);
        await bare.goto(`http://localhost:${port}/`);
        await reach(bare, 'the no-game page', () =>
            bare.waitForSelector('.no-game-steps .no-game-q'),
        );
        await reach(bare, 'the games question', () =>
            bare.getByRole('button', { name: 'Is my game supported?' }).click(),
        );
        const body = await measurePage(bare, 'the no-game page', null);
        if (!body.some(m => m.name.includes('a.no-game-link')))
            throw new Error(
                "the ring check never met its subject: the no-game page's games-list link was not measured",
            );
        all.push(...body);
        await reach(bare, 'Settings home (no game)', () => openSettingsHome(bare));
        all.push(...(await measurePage(bare, 'Settings home (no game)', null)));
        return all;
    } finally {
        await closeRouted(ctx);
    }
}

/** STEAMENTRY-03: the ring's contrast on Settings' pages, in each engine given. */
export async function checkRing(engines, { game, port, expect }) {
    for (const [engine, browser] of Object.entries(engines)) {
        const label = `${game}, focus ring, ${engine}`;
        try {
            const measured = await measureEngine(browser, { port, game });
            const problems = [
                ...ringProblems(
                    measured.map(m => ({
                        name: m.name,
                        ring: ringColours(m.style),
                        behind: m.behind,
                    })),
                ),
                ...ringOverlapProblems(
                    measured.map(m => ({
                        name: m.name,
                        box: m.box,
                        reach: ringReach({
                            outlineOffset: m.outline.offset,
                            outlineWidth: m.outline.width,
                            shadowSpread: m.outline.spread,
                        }),
                        texts: m.texts,
                    })),
                ),
            ];
            expect(label, problems.length === 0, problems.slice(0, 5).join('; '));
        } catch (err) {
            expect(label, false, err.message);
        }
    }
}
