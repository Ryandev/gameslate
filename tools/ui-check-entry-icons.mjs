/*
 * QUEST-08: a Ref entry that isn't a catalogue item shows its own picture where an item's is
 * drawn. ui-check-facts gives its copy of the pack every Ref entry this picture; the demo builds
 * no game art, so it is served here as a placeholder square.
 */

import { openAllSections } from './ui-check-facts.mjs';
import { forEachSubtab, openPanel } from './ui-check-nav.mjs';
import { placeholderPng } from './ui-check-slots.mjs';
import { untilSo } from './ui-check-still.mjs';

/* QUEST-08: the picture the check's copy gives every Ref entry, served as a placeholder square */
export const CHECK_ICON = 'ui_check_entry_icon';
const CHECK_ICON_PX = 64;

/* The row's own small icon. An opened entry draws the same picture large (QUEST-18, an
 * `.actor-picture` in its body): that one is judged by checkRefPictureWidth, not as a row icon. */
/* in the game's own image format (its assets-manifest says `webp` or `png`, ITEMS-47), so a demo
 * game that has built pictures in png is judged as one in webp */
export const ROW_ICON = `img[src*="/icons/${CHECK_ICON}."]:not(.actor-picture)`;

/** The Ref entries with no item, which show the check's picture: [] for a pack without one. */
export function refEntriesWithoutItem(pack) {
    return pack.catalogue.reference.flatMap(s => s.entries.filter(e => e.item === undefined));
}

/* QUEST-18: an Enemies list of one actor with a picture, which the check's copy of a pack that
 * lists none gives it: the demo builds no actor notes, so no game shows one otherwise */
export const CHECK_ACTORS_FILE = 'notes/ui_check_actors.json';
const CHECK_ACTOR = 'ui_check_foe';
const CHECK_ACTORS_SECTION = 'ui_check_foes';

/** The catalogue's `actorNotes` for the check: the pack's own when it has one (its file is not
 * built in the demo, so the width check then finds no Enemies list and says so). */
export function withCheckActors(actorNotes) {
    return (
        actorNotes ?? {
            file: CHECK_ACTORS_FILE,
            reference: { id: CHECK_ACTORS_SECTION, title: 'Check foes', namesSafe: true },
        }
    );
}

/* the player's built pictures, the check's among them, so the app draws it */
export async function serveCheckIcon(page, game) {
    await page.route(`**/local-assets/${game}/assets-manifest.json*`, async route => {
        const resp = await route.fetch();
        const built = resp.ok() ? await resp.json() : {};
        const icons = [...(built.icons ?? []), CHECK_ICON];
        const actors = [...(built.actors ?? []), CHECK_ACTOR];
        await route.fulfill({ json: { ...built, icons, actors } });
    });
    await page.route(`**/local-assets/${game}/icons/${CHECK_ICON}.*`, r =>
        r.fulfill({ body: placeholderPng(CHECK_ICON_PX), contentType: 'image/png' }),
    );
    await page.route(`**/local-assets/${game}/${CHECK_ACTORS_FILE}*`, r =>
        r.fulfill({
            json: { actors: { [CHECK_ACTOR]: { name: 'Check foe', picture: CHECK_ACTOR } } },
        }),
    );
    await page.route(`**/local-assets/${game}/actors/${CHECK_ACTOR}.*`, r =>
        r.fulfill({ body: placeholderPng(CHECK_ICON_PX), contentType: 'image/png' }),
    );
}

/** Whether two drawn picture widths (px) are the same to within a pixel; false for a width that
 * was never measured (NaN, 0), so a picture that didn't draw can't pass as equal to another. */
export function widthsMatch(a, b) {
    return a > 0 && b > 0 && Math.abs(a - b) <= 1;
}

/* the width of the large picture in the opened entry that `head` opens, or null when it has none;
 * the entry is closed again */
async function openedPictureWidth(page, head) {
    const opened = page.locator('.guide-entry:has(> .guide-entry-body), .actor-details');
    const before = await opened.count();
    await head.click();
    await untilSo(async () => (await opened.count()) > before);
    const pic = page.locator(
        '.guide-entry:has(> .guide-entry-body) .actor-picture, .actor-details .actor-picture',
    );
    const width = (await pic.count()) ? ((await pic.first().boundingBox())?.width ?? null) : null;
    await head.click();
    await untilSo(async () => (await opened.count()) === before);
    return width;
}

/*
 * QUEST-18: an opened Ref entry's picture draws as wide as an opened Enemies entry's. Opens the
 * first Enemies entry and the first Ref entry that opens a picture, and compares. Returns 1 when
 * both were measured, 0 when the game lists no Enemies or no Ref entry has a summary and picture.
 */
export async function checkRefPictureWidth(page, { game, expect, at }) {
    if (!(await page.locator('[data-panel-tab="reference"]').count())) return 0;
    await openPanel(page, 'Ref');
    await page.waitForTimeout(250);
    /* a manual has no opened entry beside an Enemies one: its tiles open words alone (REFMAN-31). The
     * demo games whose Ref folds hold this, and the run fails if none of them reached it */
    if (await page.locator('.ref-bar').count()) return 0;
    await openAllSections(page);
    const foes = page.locator(
        '.actor-entry .guide-entry-head:visible, .actor-entry .actor-tile-btn:visible',
    );
    if (!(await foes.count())) return 0;
    const foeWidth = await openedPictureWidth(page, foes.first());
    expect(game, foeWidth !== null, `${at} an opened Enemies entry draws no picture`);
    const heads = page.locator('.guide-entry:not(.actor-entry) .guide-entry-head:visible');
    let refWidth = null;
    for (let i = 0, n = Math.min(await heads.count(), 40); i < n && refWidth === null; i++)
        refWidth = await openedPictureWidth(page, heads.nth(i));
    if (refWidth === null) return 0;
    expect(
        game,
        widthsMatch(foeWidth, refWidth),
        `${at} an opened Ref picture is ${refWidth}px wide, an Enemies picture ${foeWidth}px`,
    ); /* QUEST-18 */
    return 1;
}

/* each of the check's row pictures on the page shown, loaded and measured */
async function measureRowIcons(page) {
    await openAllSections(page);
    /* The pictures load lazily (GuideBits' IconImg): one far below the fold isn't fetched until
     * the page nears it, so "didn't draw" would only say where the page stood. Bring each into
     * view and let it decode first; one that can't decode still fails below. Why: on 2026-12-21
     * Ocarina of Time's Characters (rows 26 and on, 3,700 px down at phone width) failed so in the
     * full demo, depending on run, and passed alone. */
    await page.$$eval(ROW_ICON, async imgs => {
        for (const i of imgs) {
            i.scrollIntoView({ block: 'center' });
            await i.decode().catch(() => undefined /* judged as "didn't draw" below */);
        }
    });
    await page.evaluate(() => window.scrollTo(0, 0));
    return page.$$eval(ROW_ICON, imgs =>
        imgs
            .filter(i => i.getClientRects().length > 0)
            .map(i => {
                const r = i.getBoundingClientRect();
                const row = i.closest('.guide-entry-head, .mm-song-title-wrap, .person-card');
                const title = row
                    ?.querySelector('.guide-entry-title, .mm-song-name, .ref-note-title')
                    ?.getBoundingClientRect();
                return {
                    loaded: i.complete && i.naturalWidth > 0 && r.width > 0 && r.height > 0,
                    beside: title
                        ? r.right <= title.left + 1 && r.bottom > title.top && r.top < title.bottom
                        : i.closest('.mm-mask-slot, .actor-tile') !== null,
                };
            }),
    );
}

/*
 * QUEST-08: a Ref entry with no item shows its own picture where an item's is drawn, before its
 * title on its row; a slot shows it in the slot, a manual's tile in the tile. Returns how many entries showed it.
 */
export async function checkRefIcons(page, { game, expect, withoutItem }) {
    if (!(await page.locator('[data-panel-tab="reference"]').count())) return 0;
    await openPanel(page, 'Ref');
    await page.waitForTimeout(250);
    const shown = [];
    await forEachSubtab(page, async () => shown.push(...(await measureRowIcons(page))));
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
            `${at} entry picture ${i + 1} isn't before its title on its row, nor in a slot or tile`,
        ); /* QUEST-08 */
    });
    return shown.length > 0 ? 1 : 0;
}
