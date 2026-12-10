/* SHELL-08: every page but the Map opens with a title strip naming it, the options button at its
 * end where the page has options; the Map has none (yarn ui:demo; tools/ui-check-specs.mjs). */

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

export async function checkTitleStrips(page, game, expect) {
    const offered = await page.$$eval('.fm-tab[data-panel-tab]', els =>
        els.map(e => e.getAttribute('data-panel-tab')),
    );
    for (const id of offered) {
        await openPanel(page, PANEL_LABEL[id]);
        await page.waitForTimeout(150);
        const strip = await stripOf(page);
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
    expect(game, settings?.title === 'Settings', "Settings isn't titled");
    expect(
        game,
        settings?.inColumn,
        "Settings' title strip is pinned, not in its scrolling column",
    );
    await page.locator('[data-panel-tab="inventory"]').first().click();
}
