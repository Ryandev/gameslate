/*
 * The spoiler level on the demo's pages (docs/specs/spoilers.md), in fresh browsers:
 *   - SPOILERS-03: a browser with nothing saved asks first, in a pop-up centred over the whole
 *     app (an iPhone in Chromium, an iPad in WebKit), with a radio button per level, then shows
 *     the game's pages once Continue saves the answer
 *   - SPOILERS-08: Items at each level: level 1 draws the found and one "?", level 2 a "?" per
 *     slot not found, level 3 every slot by its picture or name
 *   - SPOILERS-13: a "?" slot's Reveal draws that one thing, and only that
 *   - SPOILERS-47: a "?" row on the gold page stands on a plate and reads at 4.5:1
 *   - SPOILERS-11, 13: Ref's songs, stones and medallions below level 3 (ui-check-ref.mjs)
 *   - MAP-19: the map's unexplored cell at each level (ui-check-fog.mjs)
 * Screenshots of each level land in the out folder as demo-<game>-spoilers-*.png, for the
 * design-call sheet.
 */

import path from 'node:path';
import { SPOILERS_KEY, seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { forEachSubtab, openPanel } from './ui-check-nav.mjs';
import { checkRefHeldBack } from './ui-check-ref.mjs';
import { servePlaceholderIcons } from './ui-check-slots.mjs';
import { checkFog } from './ui-check-fog.mjs';
import { contrast } from './css-colour.mjs';
import { untilSo } from './ui-check-still.mjs';

/* the demo games whose Items page draws slot grids with something not found */
export const SPOILER_GAMES = new Set(['ship-of-harkinian']);

const LEVELS = ['found', 'left', 'all'];

async function openGame(
    browser,
    { game, port, icons },
    prefs,
    viewport = { width: 360, height: 780 },
) {
    const ctx = await browser.newContext({
        viewport,
        deviceScaleFactor: 2,
    });
    if (prefs) await seedSpoilers(ctx, prefs);
    /* a list with its pictures built draws each thing's mark, held or not */
    if (icons) await servePlaceholderIcons(ctx, `http://localhost:${port}`, game);
    const page = await ctx.newPage();
    await page.goto(`http://localhost:${port}/`);
    await page.waitForFunction(gid => localStorage.getItem('mabel.lastGameId') === gid, game);
    await page.waitForTimeout(300);
    return { ctx, page };
}

const slotCounts = page =>
    page.$$eval('.inv-panel .mm-mask-slot', slots => ({
        all: slots.length,
        unseen: slots.filter(s => s.classList.contains('is-unseen')).length,
        more: slots.filter(s => s.classList.contains('is-more')).length,
        /* a slot drawn as itself carries its name in its title */
        named: slots.filter(s => s.getAttribute('title')).length,
    }));

/* SPOILERS-03: the pop-up's place and shape on one screen: centred over the whole app, inside
 * the screen, dimming what's behind, its rows and button 44 px or more */
async function popupLayout(page) {
    return page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"].spoiler-ask');
        const backdrop = dialog?.parentElement;
        if (!dialog || !backdrop) return null;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const box = dialog.getBoundingClientRect();
        const cover = backdrop.getBoundingClientRect();
        const bar = document.querySelector('.fm-topbar')?.getBoundingClientRect();
        const hit =
            bar && document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2);
        const tall = el => el.getBoundingClientRect().height;
        return {
            offCentreX: Math.abs(box.left + box.width / 2 - vw / 2),
            offCentreY: Math.abs(box.top + box.height / 2 - vh / 2),
            inside: box.left >= 0 && box.top >= 0 && box.right <= vw && box.bottom <= vh,
            covers: cover.left <= 0 && cover.top <= 0 && cover.right >= vw && cover.bottom >= vh,
            /* the backdrop is what a tap on the bar reaches: the app is under it */
            barCovered: hit === backdrop,
            dim: window.getComputedStyle(backdrop).backgroundColor,
            inShell: dialog.closest('.fm-shell') !== null,
            rows: [...dialog.querySelectorAll('.choice-row')].map(tall),
            /* NaN with no Continue button: it fails the 44 px check */
            button: (b => (b ? tall(b) : NaN))(
                [...dialog.querySelectorAll('button')].find(x => x.textContent === 'Continue'),
            ),
            radios: [...dialog.querySelectorAll('input[type="radio"]')].map(r => [
                r.value,
                r.checked,
            ]),
            selects: dialog.querySelectorAll('select').length,
            focused: dialog.contains(document.activeElement),
            /* where the focus is instead, for the failure's line */
            focusAt: (el =>
                el
                    ? `${el.tagName.toLowerCase()}${el.className ? `.${el.className}` : ''}`
                    : 'nothing')(document.activeElement),
        };
    });
}

const MIN_TAP_PX = 44;
/* rounding of a centred box's half-pixel */
const CENTRE_SLACK_PX = 2;

function expectPopupLayout(expect, game, where, n) {
    const say = what => `SPOILERS-03 (${where}): ${what}`;
    expect(
        game,
        n.offCentreX <= CENTRE_SLACK_PX && n.offCentreY <= CENTRE_SLACK_PX,
        say(`the pop-up is ${n.offCentreX}px, ${n.offCentreY}px off the screen's centre`),
    );
    expect(game, n.inside, say('the pop-up runs off the screen'));
    expect(game, n.covers && n.barCovered, say("the backdrop doesn't cover the whole app"));
    expect(
        game,
        !/rgba\(0, 0, 0, 0\)|transparent/.test(n.dim) && /rgba/.test(n.dim),
        say(`the backdrop doesn't dim the app (${n.dim})`),
    );
    expect(game, !n.inShell, say('the pop-up is drawn inside the app, not over it'));
    expect(
        game,
        n.selects === 0 && n.radios.length === 3,
        say(`${n.radios.length} radio buttons, ${n.selects} dropdowns`),
    );
    expect(
        game,
        JSON.stringify(n.radios.filter(([, on]) => on)) === '[["left",true]]',
        say('level 2 is not the one chosen'),
    );
    expect(
        game,
        n.rows.length === 3 && n.rows.every(h => h >= MIN_TAP_PX) && n.button >= MIN_TAP_PX,
        say(
            `rows ${n.rows.map(Math.round).join(', ')}px, Continue ${Math.round(n.button)}px: under ${MIN_TAP_PX}`,
        ),
    );
    expect(game, n.focused, say(`the focus isn't in the pop-up (it's on ${n.focusAt})`));
}

/* The first-run questions come first (FIRSTRUN-17: read, then build, then this one), and the demo's
 * page asks them like any: each is put away with Not now, then the spoiler question must come and
 * stay (three polls running). Polls to a timeout; null once it is up, else the pop-ups that are. */
export async function reachSpoilerQuestion(page, timeoutMs = 20000) {
    const spoiler = page.locator('[role="dialog"].spoiler-ask');
    const until = Date.now() + timeoutMs;
    let steady = 0;
    while (Date.now() < until) {
        steady = (await spoiler.count()) === 1 ? steady + 1 : 0;
        if (steady >= 3) return null;
        for (const asking of ['.read-question', '.build-question']) {
            const notNow = page.locator(`${asking} button`, { hasText: 'Not now' }).first();
            /* off for the first 600 ms after it appears: tried again at the next poll */
            if ((await notNow.count()) === 1 && (await notNow.isEnabled())) {
                await notNow.click();
                steady = 0;
            }
        }
        await page.waitForTimeout(200);
    }
    const up = await page.evaluate(() =>
        [...document.querySelectorAll('[role="dialog"]')].map(d => d.className).join(' | '),
    );
    return up || 'no pop-up';
}

/* SPOILERS-03 on one screen: nothing saved, the pop-up asks over the app; a tap outside and
 * Escape leave it; a row's line picks its level; Continue saves it and shows the pages */
async function checkFirstOpenOn(browser, opts, screen) {
    const { game, expect, outDir } = opts;
    const { ctx, page } = await openGame(browser, opts, null, screen.viewport);
    try {
        const dialog = page.locator('[role="dialog"].spoiler-ask');
        const stuck = await reachSpoilerQuestion(page);
        expect(
            game,
            stuck === null && (await dialog.count()) === 1,
            `SPOILERS-03 (${screen.name}): no first-open pop-up; what is up: ${stuck}`,
        );
        if ((await dialog.count()) === 0) return;
        /* asked before the page under it is drawn: no panel names anything behind it */
        expect(
            game,
            (await page.locator('.inv-panel, .map-viewport').count()) === 0,
            `SPOILERS-03 (${screen.name}): a page is drawn behind the pop-up`,
        );
        const layout = await popupLayout(page);
        expect(game, layout !== null, `SPOILERS-03 (${screen.name}): no pop-up to measure`);
        if (layout) expectPopupLayout(expect, game, screen.name, layout);
        await page.screenshot({
            path: path.join(outDir, `demo-${game}-spoilers-ask-${screen.name}.png`),
        });
        /* it needs an answer */
        await page.mouse.click(4, 4);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
        expect(
            game,
            (await dialog.count()) === 1,
            `SPOILERS-03 (${screen.name}): a tap outside or Escape closed the pop-up`,
        );
        await dialog.locator('.choice-row .choice-row-desc').nth(2).click();
        expect(
            game,
            await dialog.locator('input[value="all"]').isChecked(),
            `SPOILERS-03 (${screen.name}): tapping a row's line didn't choose its level`,
        );
        /* Continue is held for the question's quiet time (FIRSTRUN-101): wait for it to be
         * enabled, with room for a loaded machine, then press */
        const cont = dialog.getByRole('button', { name: 'Continue' });
        await cont.waitFor({ state: 'visible' });
        await page.waitForFunction(
            () =>
                [...document.querySelectorAll('.spoiler-ask button')].some(
                    b => b.textContent === 'Continue' && !b.disabled,
                ),
            undefined,
            { timeout: 20_000 },
        );
        await cont.click();
        await untilSo(async () => (await dialog.count()) === 0);
        expect(
            game,
            (await dialog.count()) === 0,
            `SPOILERS-03 (${screen.name}): Continue left the pop-up up`,
        );
        const saved = await page.evaluate(
            ([key, gid]) => JSON.parse(localStorage.getItem(key) ?? '{}').games?.[gid]?.level,
            [SPOILERS_KEY, game],
        );
        expect(game, saved === 'all', `SPOILERS-03 (${screen.name}): Continue saved ${saved}`);
        await openPanel(page, 'Inventory');
        expect(
            game,
            (await page.locator('.inv-panel').count()) === 1,
            `SPOILERS-03 (${screen.name}): no pages after Continue`,
        );
    } finally {
        await ctx.close();
    }
}

/* an iPhone in Chromium; an iPad in WebKit, Safari's engine */
const FIRST_OPEN_SCREENS = [
    { name: 'iphone', viewport: { width: 390, height: 844 }, engine: 'chromium' },
    { name: 'ipad', viewport: { width: 820, height: 1180 }, engine: 'webkit' },
];

async function checkFirstOpen(browsers, opts) {
    for (const screen of FIRST_OPEN_SCREENS)
        await checkFirstOpenOn(browsers[screen.engine], opts, screen);
}

/* SPOILERS-08: what Items draws at one level */
async function checkLevel(browser, opts, level) {
    const { game, expect, outDir } = opts;
    const { ctx, page } = await openGame(browser, opts, spoilerPrefs([game], level));
    try {
        await openPanel(page, 'Inventory');
        await page.waitForTimeout(300);
        const n = await slotCounts(page);
        await page.screenshot({
            path: path.join(outDir, `demo-${game}-spoilers-${level}.png`),
            fullPage: true,
        });
        if (level === 'found') {
            expect(game, n.more > 0, 'SPOILERS-08: level 1 draws no "?" for the rest');
            expect(game, n.unseen === 0, `SPOILERS-08: level 1 draws ${n.unseen} "?" slots`);
        } else if (level === 'left') {
            expect(game, n.unseen > 0, 'SPOILERS-08: level 2 draws no "?" slots');
            expect(game, n.more === 0, 'SPOILERS-08: level 2 ends a grid in level 1\'s "?"');
        } else {
            expect(game, n.unseen + n.more === 0, 'SPOILERS-08: level 3 draws a "?"');
        }
        await checkFog(page, game, expect, level);
        return n;
    } finally {
        await ctx.close();
    }
}

/* SPOILERS-13: Reveal on one "?" draws that slot, by name, and leaves the others */
async function checkReveal(browser, opts) {
    const { game, expect, outDir } = opts;
    const { ctx, page } = await openGame(browser, opts, spoilerPrefs([game], 'left'));
    try {
        await openPanel(page, 'Inventory');
        await page.waitForTimeout(300);
        const before = await slotCounts(page);
        await page.locator('.inv-panel .mm-mask-slot.is-unseen').first().click();
        const reveal = page.locator('.inv-panel .mm-mask-detail .reveal-btn');
        expect(game, (await reveal.count()) === 1, 'SPOILERS-13: a "?" slot offers no Reveal');
        if ((await reveal.count()) === 0) return;
        await reveal.click();
        await untilSo(async () => (await slotCounts(page)).unseen < before.unseen);
        const after = await slotCounts(page);
        expect(
            game,
            after.unseen === before.unseen - 1 && after.named === before.named + 1,
            `SPOILERS-13: Reveal drew ${before.unseen - after.unseen} slots, named ${after.named - before.named}`,
        );
        await page.screenshot({
            path: path.join(outDir, `demo-${game}-spoilers-revealed.png`),
            fullPage: true,
        });
    } finally {
        await ctx.close();
    }
}

/* every "?" row of the page shown, read by `read` in the page: a manual's on each of its pages */
async function unseenRows(page, read) {
    const rows = [];
    await forEachSubtab(page, async () => rows.push(...(await page.$$eval('.unseen-row', read))));
    return rows;
}

/* SPOILERS-47: a "?" row's words and mark stand on a plate, not on the page's gold gradient, and
 * read at 4.5:1 against it. A row that is also a card (a chapter under "Still ahead") is the case
 * that went pale on gold. */
async function checkUnseenRows(browser, opts) {
    const { game, expect } = opts;
    const { ctx, page } = await openGame(browser, opts, spoilerPrefs([game], 'left'));
    try {
        let rows = 0;
        for (const label of ['Missions', 'Ref']) {
            await openPanel(page, label);
            await page.waitForTimeout(300);
            const read = await unseenRows(page, els =>
                els
                    .filter(el => el.getClientRects().length > 0)
                    .map(el => {
                        const s = window.getComputedStyle(el);
                        const ink = sel => window.getComputedStyle(el.querySelector(sel)).color;
                        return {
                            plate: s.backgroundColor,
                            image: s.backgroundImage,
                            label: ink('.unseen-row-label'),
                            mark: ink('.unseen-mark'),
                        };
                    }),
            );
            rows += read.length;
            for (const r of read) {
                expect(
                    game,
                    r.image === 'none',
                    `SPOILERS-47: a "?" row on ${label} is painted with the page's gradient`,
                );
                for (const part of ['label', 'mark']) {
                    const ratio = r.image === 'none' ? contrast(r[part], r.plate) : 1;
                    expect(
                        game,
                        ratio >= 4.5,
                        `SPOILERS-47: a "?" row's ${part} on ${label} reads at ${ratio.toFixed(1)}:1`,
                    );
                }
            }
        }
        expect(game, rows > 0, 'SPOILERS-47: no "?" row on Missions or Ref at level 2 to measure');
    } finally {
        await ctx.close();
    }
}

/** Runs the spoiler checks for a game that has slot grids; `browser` and `safari` are the
 * unseeded Chromium and WebKit. */
export async function checkSpoilers(browser, opts) {
    if (!SPOILER_GAMES.has(opts.game)) return;
    await checkFirstOpen({ chromium: browser, webkit: opts.safari }, opts);
    const counts = {};
    for (const level of LEVELS) counts[level] = await checkLevel(browser, opts, level);
    opts.expect(
        opts.game,
        counts.found.named < counts.all.named,
        `SPOILERS-08: level 1 names ${counts.found.named} slots, level 3 ${counts.all.named}`,
    );
    await checkReveal(browser, opts);
    await checkUnseenRows(browser, opts);
    const pictured = { ...opts, icons: true };
    await checkRefHeldBack(
        level => openGame(browser, pictured, spoilerPrefs([opts.game], level)),
        opts,
    );
}
