/* SHELL-08: every page but the Map opens with a title strip naming it, the options button at its
 * end where the page has options; the Map has none. SHELL-14: nothing but a warning banner sits
 * between the bar and the page's column (yarn ui:demo; tools/ui-check-specs.mjs). */

import { PANEL_LABEL, openPanel } from './ui-check-nav.mjs';

const stripOf = page =>
    page.evaluate(() => {
        const strip = document.querySelector('.p-page-tools');
        if (!strip || strip.getClientRects().length === 0) return null;
        /* it scrolls with the page's cards: its nearest scrolling ancestor is the page's own
         * column (Settings sits outside .fm-main), and it has no background of its own */
        let scroller = strip.parentElement;
        while (scroller && !/(auto|scroll)/.test(window.getComputedStyle(scroller).overflowY))
            scroller = scroller.parentElement;
        const bg = window.getComputedStyle(strip).backgroundColor;
        return {
            inColumn: Boolean(scroller?.matches('.p-body, .chat-feed, .settings-page')),
            ownBackground: !(bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)'),
            title: strip.querySelector('.p-page-title')?.textContent.trim() ?? '',
            lastIsOptions: /panel options$/.test(
                strip.lastElementChild?.getAttribute('aria-label') ?? '',
            ),
        };
    });

/* SHELL-15: a page's or the map's tool buttons (options, Note, Nudge) are drawn one height */
const toolHeights = page =>
    page.$$eval('.p-page-tools .tool-btn, .map-bar-top .tool-btn', els =>
        els
            .filter(e => e.getClientRects().length > 0)
            .map(e => Math.round(e.getBoundingClientRect().height)),
    );
const TOOL_BTN_PX = 34;

/* how far the page's column (the Map's .fm-main) starts below the bar, less any warning banner:
 * anything else in that gap is pinned (SHELL-14) */
const pinnedGap = page =>
    page.evaluate(() => {
        const bar = document.querySelector('.fm-topbar').getBoundingClientRect();
        const strip = document.querySelector('.p-page-tools');
        let column = document.querySelector('.fm-main');
        if (strip && strip.getClientRects().length > 0) {
            column = strip.parentElement;
            while (column && !/(auto|scroll)/.test(window.getComputedStyle(column).overflowY))
                column = column.parentElement;
        }
        const banners = [...document.querySelectorAll('.no-game, .unsupported-game')]
            .filter(b => b.getClientRects().length > 0)
            .reduce((sum, b) => sum + b.getBoundingClientRect().height, 0);
        /* a pack's status strip, wherever it is drawn, shows its text whole */
        const phase = document.querySelector('.mm-moonfall-phase');
        const stripCut =
            phase !== null &&
            phase.getClientRects().length > 0 &&
            (phase.clientWidth === 0 || phase.scrollWidth > phase.clientWidth + 1);
        return {
            gap: Math.round(column.getBoundingClientRect().top - bar.bottom - banners),
            stripCut,
            hasStrip: phase !== null && phase.getClientRects().length > 0,
        };
    });

const MAX_GAP_PX = 2;

export async function checkTitleStrips(page, game, expect) {
    const offered = await page.$$eval('.fm-tab[data-panel-tab]', els =>
        els.map(e => e.getAttribute('data-panel-tab')),
    );
    for (const id of offered) {
        await openPanel(page, PANEL_LABEL[id]);
        await page.waitForTimeout(150);
        const strip = await stripOf(page);
        const { gap, stripCut, hasStrip } = await pinnedGap(page);
        /* a pack's status strip (a clock) shows on Items alone (SHELL-14) */
        if (id !== 'inventory')
            expect(game, !hasStrip, `${PANEL_LABEL[id]} shows the status strip; Items alone does`);
        expect(
            game,
            gap <= MAX_GAP_PX,
            `${PANEL_LABEL[id]}: ${gap} px pinned between the bar and its column`,
        );
        expect(game, !stripCut, `${PANEL_LABEL[id]}: the status strip's text is cut off`);
        const heights = await toolHeights(page);
        expect(
            game,
            heights.every(h => h === TOOL_BTN_PX),
            `${PANEL_LABEL[id]}: tool buttons ${heights.join('/')} px tall, not all ${TOOL_BTN_PX}`,
        );
        if (id === 'map') {
            expect(game, strip === null, 'the Map has a title strip');
            continue;
        }
        expect(game, Boolean(strip?.title), `${PANEL_LABEL[id]} has no title strip`);
        expect(
            game,
            strip?.inColumn,
            `${PANEL_LABEL[id]}'s title strip is pinned, not in its scrolling column`,
        );
        expect(
            game,
            !strip?.ownBackground,
            `${PANEL_LABEL[id]}'s title strip has a background of its own`,
        );
        if (['inventory', 'missions', 'chat'].includes(id))
            expect(
                game,
                strip?.lastIsOptions,
                `${PANEL_LABEL[id]}'s options aren't at its strip's end`,
            );
    }
    await page.locator('[data-panel-tab="settings"]').first().click();
    const settings = await stripOf(page);
    const { gap: settingsGap, hasStrip: settingsStrip } = await pinnedGap(page);
    expect(game, !settingsStrip, 'Settings shows the status strip; Items alone does');
    expect(
        game,
        settingsGap <= MAX_GAP_PX,
        `Settings: ${settingsGap} px pinned between the bar and its column`,
    );
    expect(
        game,
        settings?.title === 'GameSlate settings',
        `Settings is titled "${settings?.title}", not "GameSlate settings" (SETTINGS-300)`,
    );
    expect(
        game,
        settings?.inColumn,
        "Settings' title strip is pinned, not in its scrolling column",
    );
    await page.locator('[data-panel-tab="inventory"]').first().click();
}

/** The pack's status strip (a clock, a level's stats), read where it shows: on Items (SHELL-14). */
export async function statusStripOnItems(page) {
    await openPanel(page, PANEL_LABEL.inventory);
    return page
        .locator('.mm-moonfall-strip')
        .innerText()
        .catch(() => '');
}

/** A live clock in the status strip reaches the screen: the demo's advances a minute a frame. */
export async function checkClockTicks(page, game, expect) {
    const before = await statusStripOnItems(page);
    await page.waitForTimeout(1500);
    const after = await statusStripOnItems(page);
    expect(game, before !== '' && before !== after, `clock strip did not tick ("${before}")`);
}
