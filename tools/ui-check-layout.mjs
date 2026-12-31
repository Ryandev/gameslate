/*
 * Offline checks of where things sit and what colour they take, from the maintainer's design calls
 * of 2026-12-12 (ui-check-specs.mjs runs them on every demo game). `expect(game, ok, message)`
 * records a failure.
 */

import { channels } from './css-colour.mjs';
import { openPanel, PANEL_LABEL } from './ui-check-nav.mjs';

/* a phone held upright, and the same phone on its side: Note's word goes only upright */
const PHONE_UPRIGHT = { width: 360, height: 780 };
const PHONE_ON_ITS_SIDE = { width: 844, height: 390 };

/* the tools' words, and whether each shows: with the place in the map's corner as the demo has it,
 * or under floor buttons (the bar without its corner class, as a place with floors draws it) */
async function toolWords(page, placeInCorner) {
    return page.$$eval(
        '.map-bar-top',
        ([bar], corner) => {
            const had = bar.classList.contains('has-place-in-corner');
            bar.classList.toggle('has-place-in-corner', corner);
            /* by name: another tool joining the bar isn't MAP-10's business. Nudge waits for an AI,
             * which the demo has none of: ui-check-ask-hidden holds its word */
            const words = ['Note'].map(name => {
                const s = bar.querySelector(`.tool-btn[aria-label="${name}"] > span`);
                return [name, Boolean(s) && s.getClientRects().length > 0];
            });
            bar.classList.toggle('has-place-in-corner', had);
            return words;
        },
        placeInCorner,
    );
}

/** MAP-10: Note shows its word, except on a phone held upright, wherever the place sits. */
async function checkMapToolWords(page, game, expect) {
    const back = page.viewportSize();
    await openPanel(page, 'Map');
    /* a game whose map has nothing to draw has no tool bar (Super Mario 64's demo) */
    if ((await page.locator('.map-bar-top').count()) === 0) return;
    for (const [size, words] of [
        [PHONE_UPRIGHT, false],
        [PHONE_ON_ITS_SIDE, true],
    ]) {
        await page.setViewportSize(size);
        await page.waitForTimeout(200);
        for (const corner of [true, false]) {
            const shown = await toolWords(page, corner);
            const at = `at ${size.width}x${size.height}, the place ${corner ? 'in the corner' : 'under floors'}`;
            /* MAP-10 */
            for (const [name, visible] of shown)
                expect(
                    game,
                    visible === words,
                    `MAP-10: ${at}, "${name}" ${visible ? 'shows' : 'hides'} its word`,
                );
        }
    }
    await page.setViewportSize(back);
}

/** ITEMS-20: a picture section's title is inside its card, as Missions' are (MISSIONS-11). */
async function checkSlotTitlesInside(page, game, expect) {
    await openPanel(page, PANEL_LABEL.inventory);
    const outside = await page.evaluate(() => {
        if (document.documentElement.dataset.frame !== 'page') return [];
        const card = el => {
            for (let a = el.parentElement; a; a = a.parentElement)
                if (window.getComputedStyle(a).backgroundImage.includes('gradient')) return a;
            return null;
        };
        return [...document.querySelectorAll('.sec-kicker')]
            .filter(k => k.getClientRects().length > 0)
            .filter(k => k.parentElement?.querySelector(':scope > .mm-mask-grid'))
            .filter(k => {
                const grid = k.parentElement.querySelector(':scope > .mm-mask-grid');
                const c = card(k);
                return !c || !c.contains(grid);
            })
            .map(k => k.textContent.trim());
    });
    /* ITEMS-20 */
    for (const title of outside)
        expect(game, false, `ITEMS-20: the "${title}" title sits outside its card`);
}

/* the demo games whose walkthrough has chapters with a count (MISSIONS-14, #765): the check must
 * find one. A chapter's count is over all its cards; only a flag that can't be read now is said
 * under it, so the "not tracked" line is measured wherever it is drawn */
const COUNTED_GAMES = new Set(['ship-of-harkinian']);

/* a count with "N not tracked" on the open tab: is that line beside the count? */
const measureUntrackedCounts = page =>
    page.$$eval(
        '.guide-chapter .ref-acc-badge, .goal-section > .sec-kicker > span:last-child',
        badges =>
            badges
                .map(b => [b, b.querySelector('.is-untracked')])
                .filter(([, u]) => u && u.getClientRects().length > 0)
                .map(([b, u]) => ({
                    text: b.textContent.trim(),
                    section: b.parentElement.classList.contains('sec-kicker'),
                    beside:
                        u.getBoundingClientRect().top <
                        b.firstElementChild.getBoundingClientRect().bottom - 1,
                })),
    );

/* the text of every chapter's count that has nothing said under it, on the open tab */
const measureChapterCounts = page =>
    page.$$eval('.guide-chapter .ref-acc-badge', badges =>
        badges
            .filter(b => b.getClientRects().length > 0 && !b.querySelector('.is-untracked'))
            .map(b => b.textContent.trim()),
    );

/** MISSIONS-14, MISSIONS-17: a chapter's or a section's "N not tracked" is under its count. */
async function checkChapterCounts(page, game, expect) {
    await openPanel(page, 'Missions');
    const tabs = page.locator('.inv-subtab');
    const counts = [];
    const chapterCounts = [];
    for (let i = 0; i < Math.max(1, await tabs.count()); i++) {
        if (await tabs.count()) await tabs.nth(i).click();
        await page.waitForTimeout(200);
        counts.push(...(await measureUntrackedCounts(page)));
        chapterCounts.push(...(await measureChapterCounts(page)));
    }
    /* MISSIONS-14 */
    expect(
        game,
        chapterCounts.length > 0 || !COUNTED_GAMES.has(game),
        'MISSIONS-14: no chapter with a count was found to measure',
    );
    /* MISSIONS-14: a count with nothing said under it is one plain "N/M" (a step the game doesn't
     * record is counted in it, with no mark of its own) */
    for (const text of chapterCounts)
        expect(game, /^\d+\/\d+$/.test(text), `MISSIONS-14: "${text}" is not one count`);
    /* MISSIONS-14, MISSIONS-17 */
    for (const { text, beside, section } of counts) {
        const id = section ? 'MISSIONS-17' : 'MISSIONS-14';
        expect(game, !beside, `${id}: "${text}" says what isn't tracked beside the count`);
    }
}

const distance = (a, b) => {
    const [x, y] = [channels(a), channels(b)];
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

/** SHELL-17: in a page theme, the current tab's plate is tinted from the cards, not the trim. */
async function checkTabPlateTint(page, game, expect) {
    const plate = await page.evaluate(() => {
        const active = document.querySelector('.fm-tab.active');
        if (document.documentElement.dataset.frame !== 'page' || !active) return null;
        const mixOf = colour => {
            const probe = document.createElement('i');
            probe.style.background = `color-mix(in srgb, var(${colour}) 13%, var(--app-bg))`;
            active.parentElement.append(probe);
            const c = window.getComputedStyle(probe).backgroundColor;
            probe.remove();
            return c;
        };
        return {
            fill: window.getComputedStyle(active).backgroundColor,
            card: mixOf('--page-top'),
            trim: mixOf('--trim'),
        };
    });
    if (!plate || distance(plate.card, plate.trim) < 1) return;
    /* SHELL-17 */
    expect(
        game,
        distance(plate.fill, plate.card) < distance(plate.fill, plate.trim),
        `SHELL-17: the current tab's plate (${plate.fill}) takes the trim's colour, not the cards'`,
    );
}

/** The 2026-12-12 calls, on whichever pages this game has. */
export async function checkLayout(page, game, expect, tabs) {
    if (tabs.includes('Map')) await checkMapToolWords(page, game, expect);
    await checkSlotTitlesInside(page, game, expect);
    if (tabs.includes('Missions')) await checkChapterCounts(page, game, expect);
    await checkTabPlateTint(page, game, expect);
}
