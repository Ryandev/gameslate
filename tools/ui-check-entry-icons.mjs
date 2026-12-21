/*
 * QUEST-08: a Ref entry that isn't a catalogue item shows its own picture where an item's is
 * drawn. ui-check-facts gives its copy of the pack every Ref entry this picture; the demo builds
 * no game art, so it is served here as a placeholder square.
 */

import { openAllSections } from './ui-check-facts.mjs';
import { openPanel } from './ui-check-nav.mjs';
import { placeholderPng } from './ui-check-slots.mjs';

/* QUEST-08: the picture the check's copy gives every Ref entry, served as a placeholder square */
export const CHECK_ICON = 'ui_check_entry_icon';
const CHECK_ICON_PX = 64;

/** The Ref entries with no item, which show the check's picture: [] for a pack without one. */
export function refEntriesWithoutItem(pack) {
    return pack.catalogue.reference.flatMap(s => s.entries.filter(e => e.item === undefined));
}

/* the player's built pictures, the check's among them, so the app draws it */
export async function serveCheckIcon(page, game) {
    await page.route(`**/local-assets/${game}/assets-manifest.json*`, async route => {
        const resp = await route.fetch();
        const built = resp.ok() ? await resp.json() : {};
        const icons = [...(built.icons ?? []), CHECK_ICON];
        await route.fulfill({ json: { ...built, icons } });
    });
    await page.route(`**/local-assets/${game}/icons/${CHECK_ICON}.webp*`, r =>
        r.fulfill({ body: placeholderPng(CHECK_ICON_PX), contentType: 'image/png' }),
    );
}

/*
 * QUEST-08: a Ref entry with no item shows its own picture where an item's is drawn, before its
 * title on its row; a slot shows it in the slot. Returns how many entries showed it.
 */
export async function checkRefIcons(page, { game, expect, withoutItem }) {
    if (!(await page.locator('[data-panel-tab="reference"]').count())) return 0;
    await openPanel(page, 'Ref');
    await page.waitForTimeout(250);
    await openAllSections(page);
    /* The pictures load lazily (GuideBits' IconImg): one far below the fold isn't fetched until
     * the page nears it, so "didn't draw" would only say where the page stood. Bring each into
     * view and let it decode first; one that can't decode still fails below. Why: on 2026-12-21
     * Ocarina of Time's Characters (rows 26 and on, 3,700 px down at phone width) failed so in the
     * full demo, depending on run, and passed alone. */
    await page.$$eval(`img[src*="/icons/${CHECK_ICON}.webp"]`, async imgs => {
        for (const i of imgs) {
            i.scrollIntoView({ block: 'center' });
            await i.decode().catch(() => undefined /* judged as "didn't draw" below */);
        }
    });
    await page.evaluate(() => window.scrollTo(0, 0));
    const shown = await page.$$eval(`img[src*="/icons/${CHECK_ICON}.webp"]`, imgs =>
        imgs
            .filter(i => i.getClientRects().length > 0)
            .map(i => {
                const r = i.getBoundingClientRect();
                const row = i.closest('.guide-entry-head, .mm-song-title-wrap');
                const title = row
                    ?.querySelector('.guide-entry-title, .mm-song-name')
                    ?.getBoundingClientRect();
                return {
                    loaded: i.complete && i.naturalWidth > 0 && r.width > 0 && r.height > 0,
                    beside: title
                        ? r.right <= title.left + 1 && r.bottom > title.top && r.top < title.bottom
                        : i.closest('.mm-mask-slot') !== null,
                };
            }),
    );
    const at = 'Ref:';
    expect(
        game,
        withoutItem === 0 || shown.length > 0,
        `${at} no entry without an item shows its own picture`,
    ); /* QUEST-08 */
    expect(
        game,
        shown.length <= withoutItem,
        `${at} ${shown.length} entries show their own picture, but only ${withoutItem} have no item: an item's picture didn't win`,
    ); /* QUEST-08 */
    shown.forEach((s, i) => {
        expect(game, s.loaded, `${at} entry picture ${i + 1} didn't draw`);
        expect(
            game,
            s.beside,
            `${at} entry picture ${i + 1} isn't before its title on its row, nor in a slot`,
        ); /* QUEST-08 */
    });
    return shown.length > 0 ? 1 : 0;
}
