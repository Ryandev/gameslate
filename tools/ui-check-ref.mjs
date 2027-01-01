/*
 * The Zelda games' Ref (yarn ui:demo; tools/ui-check-demo.mjs), as folding sections (packs before
 * their Ref was a manual) or as a manual's pages: every one opens, one page shows at a time, the
 * songs are all there with their notes and the learned ones marked, the stones and medallions are
 * counted, and at a lower spoiler level what isn't found has no name anywhere in its list.
 */

import path from 'node:path';
import { forEachSubtab, openFolds, openPanel } from './ui-check-nav.mjs';
import { untilSo } from './ui-check-still.mjs';

/* A list and where it is: the manual's page, or the folding sections, that hold it. */
const SONGS = { what: 'songs', page: 'Songs', sections: /Songs|Melodies|Awakening/ };
const QUEST = {
    what: 'stones and medallions',
    page: 'Quest status',
    sections: /^(Spiritual Stones|Medallions)$/,
};
const STONE = /^(Kokiri['’]s|Goron['’]s|Zora['’]s) /;
const MEDALLION = / Medallion$/;

const isManual = async page => (await page.locator('.ref-bar').count()) > 0;
const pageTab = (page, name) =>
    page.locator('.ref-bar-entry').filter({ hasText: new RegExp(`^${name}$`) });

/** Opens the list's page or sections; where it is drawn, as a locator (none when it's not there). */
async function openList(page, list) {
    await openPanel(page, 'Ref');
    if (await isManual(page)) {
        const tab = pageTab(page, list.page);
        if ((await tab.count()) === 0) return null;
        await tab.click();
        return page.locator(`.ref-page[aria-label="${list.page}"]`);
    }
    await openFolds(page);
    return page.locator('.ref-acc').filter({
        has: page.locator('.ref-acc-title', { hasText: list.sections }),
    });
}

const ENTRY = '.mm-mask-slot, .actor-tile, .move-card, .relic-card';

/** The list's entries as drawn: a slot, a tile or a card each, with its name when it shows one. */
async function readList(page, list) {
    const at = await openList(page, list);
    if (at === null) return [];
    return at.locator(ENTRY).evaluateAll(els =>
        els.map(el => {
            const held = el.matches('.is-unseen, .is-held') || !!el.querySelector('.is-unseen');
            const name = el.querySelector('.actor-tile-name, .ref-note-title')?.textContent;
            return {
                name: held ? null : (name ?? el.getAttribute('title') ?? '').trim(),
                held,
                got: el.matches('.is-owned, .is-done') || !!el.querySelector('.move-cast'),
            };
        }),
    );
}

/** Each entry with no notes to play, by name: a card draws them, a slot or a tile once tapped. */
async function withoutNotes(page, list) {
    const entries = (await openList(page, list)).locator(ENTRY);
    const missing = [];
    for (let i = 0; i < (await entries.count()); i++) {
        const entry = entries.nth(i);
        const card = await entry.evaluate(el => el.matches('.move-card, .relic-card'));
        if (!card) {
            const button = entry.locator('.actor-tile-btn');
            await ((await button.count()) ? button : entry).click();
        }
        const notes = (card ? entry : page.locator('.mm-mask-detail, .actor-details')).locator(
            '.mm-song-notes > *',
        );
        if ((await notes.count()) === 0) missing.push(i + 1);
    }
    return missing;
}

/** Folding sections: each opens, and each closes. */
async function checkSections(page, game, expect) {
    const sections = await page.locator('.quickref-panel .ref-acc').count();
    expect(game, sections >= 4, `expected >=4 Ref sections, got ${sections}`);
    await openFolds(page);
    const bodies = page.locator('.quickref-panel .ref-acc-body');
    await untilSo(async () => (await bodies.count()) === sections);
    const open = await bodies.count();
    expect(game, open === sections, `expanded ${open}/${sections} Ref sections`);
    const opened = page.locator('.quickref-panel .ref-acc-head[aria-expanded="true"]');
    for (let i = 0; i < sections && (await opened.count()) > 0; i++) await opened.first().click();
    await untilSo(async () => (await bodies.count()) === 0);
    expect(game, (await bodies.count()) === 0, 'a Ref section stays open after closing them all');
}

/** A manual's pages: each entry of the bar opens its own page, with words on it, and only that one. */
async function checkPages(page, game, expect) {
    const seen = [];
    await forEachSubtab(page, async name => {
        const shown = await page.$$eval('.ref-page', els =>
            els.map(el => ({
                title: el.getAttribute('aria-label'),
                words: (el.textContent ?? '').trim().length,
                headed: !!el.querySelector('.ref-page-heading')?.textContent?.trim(),
            })),
        );
        const current = await page.locator('.ref-bar-entry[aria-current="page"]').allTextContents();
        const titles = shown.map(s => s.title).join(', ');
        expect(game, titles === name, `Ref's "${name}" shows the page "${titles}"`);
        expect(game, current.join() === name, `Ref's bar marks "${current}" on "${name}"`);
        for (const s of shown)
            expect(
                game,
                s.headed && s.words > s.title.length * 2,
                `Ref's "${name}" page has nothing on it`,
            );
        seen.push(name);
    });
    expect(game, seen.length >= 4, `expected >=4 Ref pages, got ${seen.length} (${seen})`);
    expect(game, new Set(seen).size === seen.length, `Ref names a page twice: ${seen}`);
}

export async function checkZeldaReference(page, game, expect, OUT_DIR) {
    await openPanel(page, 'Ref');
    await page.waitForTimeout(300);
    await ((await isManual(page)) ? checkPages : checkSections)(page, game, expect);
    /* at "Everything" (the demo's level, demo-spoilers.mjs) every song shows, learned or not */
    const songs = await readList(page, SONGS);
    const named = songs.filter(s => s.name).length;
    expect(game, named >= 12, `expected >=12 named songs in Ref, got ${named}`);
    const learned = songs.filter(s => s.got).length;
    expect(
        game,
        learned > 0 && learned < songs.length,
        `demo state has some of the songs but Ref marks ${learned} of ${songs.length} learned`,
    );
    if (songs.length > 0) {
        const silent = await withoutNotes(page, SONGS);
        expect(game, silent.length === 0, `Ref's songs ${silent} show no notes to play`);
    }
    await page.screenshot({ path: path.join(OUT_DIR, `demo-${game}-ref.png`), fullPage: true });
}

/** The stones and medallions Ref names, as "stones+medallions"; back on Inventory after. */
export async function countQuestStones(page) {
    const names = (await readList(page, QUEST)).map(e => e.name ?? '');
    const count = kind => names.filter(n => kind.test(n)).length;
    const got = `${count(STONE)}+${count(MEDALLION)}`;
    await openPanel(page, 'Inventory');
    await page.waitForTimeout(300);
    return got;
}

/** SPOILERS-11, SPOILERS-13: below "Everything" a song or a medallion not got is a "?" at level 2, is left out
 * at level 1, and has its name nowhere in its list's markup at either; one Reveal names one. */
export async function checkRefHeldBack(openAt, { game, expect }) {
    const all = await openAt('all');
    const wanted = {};
    try {
        for (const list of [SONGS, QUEST]) {
            const entries = await readList(all.page, list);
            /* the quest screen's other things may be named before they're got */
            wanted[list.what] =
                list === QUEST
                    ? entries.filter(e => STONE.test(e.name) || MEDALLION.test(e.name))
                    : entries;
        }
    } finally {
        await all.ctx.close();
    }
    for (const level of ['found', 'left']) {
        const { ctx, page } = await openAt(level);
        try {
            for (const list of [SONGS, QUEST]) {
                const want = wanted[list.what];
                const at = `SPOILERS-11: Ref's ${list.what} at "${level}"`;
                const missing = want.filter(e => !e.got);
                const got = want.filter(e => e.got);
                expect(game, missing.length > 0 && got.length > 0, `${at}: nothing to tell apart`);
                if (want.length === 0) continue;
                const drawn = await readList(page, list);
                const names = drawn.map(e => e.name);
                const lost = got.filter(e => !names.includes(e.name)).map(e => e.name);
                expect(game, lost.length === 0, `${at}: ${lost} are got but not shown`);
                const markup = (
                    await (await openList(page, list)).evaluateAll(els => els.map(e => e.outerHTML))
                ).join('');
                const told = missing.filter(e => markup.includes(e.name)).map(e => e.name);
                expect(game, told.length === 0, `${at}: names ${told}, not got`);
                if (level === 'left')
                    await checkOneReveal(page, list, { game, expect, at, missing });
            }
        } finally {
            await ctx.close();
        }
    }
}

async function checkOneReveal(page, list, { game, expect, at, missing }) {
    const heldNow = async () => (await readList(page, list)).filter(e => e.held).length;
    const before = await heldNow();
    expect(game, before >= missing.length, `${at}: ${before} "?" for ${missing.length} not got`);
    const first = (await openList(page, list))
        .locator(ENTRY)
        .filter({ has: page.locator('.unseen-mark, .reveal-btn') })
        .first();
    if ((await first.count()) === 0) return;
    const button = first.locator('.actor-tile-btn');
    if ((await first.locator('.reveal-btn').count()) === 0)
        await ((await button.count()) ? button : first).click();
    const reveal = page.locator('.quickref-panel .reveal-btn:visible');
    expect(game, (await reveal.count()) > 0, `${at}: a "?" offers no Reveal`);
    if ((await reveal.count()) === 0) return;
    await reveal.first().click();
    await untilSo(async () => (await heldNow()) < before);
    const after = await heldNow();
    expect(game, after === before - 1, `${at}: one Reveal named ${before - after}`);
}
