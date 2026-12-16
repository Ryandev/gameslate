/*
 * The spoiler level on the demo's pages (docs/specs/spoilers.md), in fresh browsers:
 *   - SPOILERS-03: a browser with nothing saved asks first, with the level dropdown, then shows
 *     the game's pages once answered
 *   - SPOILERS-08: Items at each level: level 1 draws the found and one "?", level 2 a "?" per
 *     slot not found, level 3 every slot by its picture or name
 *   - SPOILERS-13: a "?" slot's Reveal draws that one thing, and only that
 * Screenshots of each level land in the out folder as demo-<game>-spoilers-*.png, for the
 * design-call sheet.
 */

import path from 'node:path';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { openPanel } from './ui-check-nav.mjs';

/* the demo games whose Items page draws slot grids with something not found */
export const SPOILER_GAMES = new Set(['ship-of-harkinian']);

const LEVELS = ['found', 'left', 'all'];

async function openGame(browser, { game, port }, prefs) {
    const ctx = await browser.newContext({
        viewport: { width: 360, height: 780 },
        deviceScaleFactor: 2,
    });
    if (prefs) await seedSpoilers(ctx, prefs);
    const page = await ctx.newPage();
    await page.goto(`http://localhost:${port}/`);
    await page.waitForFunction(gid => localStorage.getItem('gameslate.lastGameId') === gid, game, {
        timeout: 15000,
    });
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

/* SPOILERS-03: nothing saved: the card asks, and Done shows the pages */
async function checkFirstOpen(browser, opts) {
    const { game, expect, outDir } = opts;
    const { ctx, page } = await openGame(browser, opts, null);
    try {
        const card = page.locator('.spoiler-ask');
        await card.waitFor({ timeout: 5000 }).catch(() => undefined);
        expect(game, (await card.count()) === 1, 'SPOILERS-03: no first-open spoiler question');
        if ((await card.count()) === 0) return;
        const options = await card.locator('select option').allTextContents();
        expect(
            game,
            options.length === 3,
            `SPOILERS-03: the question offers ${options.length} levels`,
        );
        expect(
            game,
            (await card.locator('select').inputValue()) === 'left',
            'SPOILERS-02: the question starts somewhere other than level 2',
        );
        /* asked before the page under it is drawn: no panel names anything behind the card */
        expect(
            game,
            (await page.locator('.inv-panel, .map-viewport').count()) === 0,
            'SPOILERS-03: a page is drawn behind the question',
        );
        await page.screenshot({ path: path.join(outDir, `demo-${game}-spoilers-ask.png`) });
        await card.locator('button', { hasText: 'Done' }).click();
        await page.waitForTimeout(200);
        expect(
            game,
            (await page.locator('.spoiler-ask').count()) === 0,
            'SPOILERS-03: Done left the question up',
        );
        await openPanel(page, 'Inventory');
        expect(
            game,
            (await page.locator('.inv-panel').count()) === 1,
            'SPOILERS-03: no pages after Done',
        );
    } finally {
        await ctx.close();
    }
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
        await page.waitForTimeout(200);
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

/** Runs the spoiler checks for a game that has slot grids; `browser` is the unseeded one. */
export async function checkSpoilers(browser, opts) {
    if (!SPOILER_GAMES.has(opts.game)) return;
    await checkFirstOpen(browser, opts);
    const counts = {};
    for (const level of LEVELS) counts[level] = await checkLevel(browser, opts, level);
    opts.expect(
        opts.game,
        counts.found.named < counts.all.named,
        `SPOILERS-08: level 1 names ${counts.found.named} slots, level 3 ${counts.all.named}`,
    );
    await checkReveal(browser, opts);
}
