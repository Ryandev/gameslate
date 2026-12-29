/*
 * Ref's sections at iPad landscape, in Chrome and WebKit: every entry of a section that isn't a
 * slot grid starts at the same x and spans the section's width (QUEST-19), and so does every card of a
 * manual's page (REFMAN-24). Before 2026-12-22 the
 * sections drew in an auto-fill grid, three columns wide on an iPad.
 */

import { IPAD_LANDSCAPE } from './ui-check-slots.mjs';
import { forEachSubtab, openFolds, openPanel } from './ui-check-nav.mjs';

/* sub-pixel layout rounding */
const SLACK_PX = 1;

/**
 * What is wrong with Ref's sections, given each as `{ title, list: {left, width}, rows: {left,
 * width}[] }`: an entry off the list's left edge or short of its width sits in a column.
 */
export function rowProblems(sections) {
    const problems = [];
    for (const { title, list, rows } of sections) {
        const xs = new Set(rows.map(r => Math.round(r.left)));
        if (xs.size > 1) problems.push(`${title}: entries start at ${xs.size} different x`);
        for (const r of rows)
            if (r.width < list.width - SLACK_PX)
                problems.push(`${title}: an entry is ${r.width}px in a ${list.width}px list`);
    }
    return problems;
}

/** Measured in the page: each open non-slot Ref section's list, or a manual page's, and its entries. */
function measureSections() {
    const box = el => {
        const r = el.getBoundingClientRect();
        return { left: r.left, width: r.width };
    };
    const folds = [...document.querySelectorAll('.quickref-panel .ref-acc')].map(sec => ({
        title: sec.querySelector('.ref-acc-title')?.textContent?.trim() ?? '',
        list: sec.querySelector('.mm-song-list'),
    }));
    const pages = [...document.querySelectorAll('.ref-page')].map(sec => ({
        title: sec.getAttribute('aria-label') ?? '',
        list: sec.querySelector('.person-list'),
    }));
    return [...folds, ...pages]
        .filter(s => s.list)
        .map(s => ({
            title: s.title,
            list: box(s.list),
            rows: [...s.list.children].filter(c => c.getClientRects().length > 0).map(box),
        }));
}

/* settled when no section is closed and every open section's list is attached */
const sectionsSettled = page =>
    page.waitForFunction(
        () =>
            document.querySelectorAll('.ref-acc-head[aria-expanded="false"]').length === 0 &&
            [...document.querySelectorAll('.quickref-panel .ref-acc')].every(
                sec =>
                    sec.querySelector('.ref-acc-body') === null ||
                    sec.querySelector('.mm-song-list, .mm-mask-slot') !== null ||
                    sec.querySelector('.empty-note') !== null,
            ),
    );

export async function checkRefRows({ browser, engine, game, url, ready, expect }) {
    const ctx = await browser.newContext({ viewport: IPAD_LANDSCAPE });
    try {
        const page = await ctx.newPage();
        await page.goto(url);
        await ready(page);
        await openPanel(page, 'Ref');
        const sections = [];
        await forEachSubtab(page, async () => {
            await openFolds(page);
            await sectionsSettled(page);
            sections.push(...(await page.evaluate(measureSections)));
        });
        const rows = sections.reduce((n, s) => n + s.rows.length, 0);
        /* the check measured something: a demo game's Ref has sections of entries */
        expect(game, rows > 1, `${engine} iPad Ref: no entries measured`);
        /* QUEST-19 */
        for (const p of rowProblems(sections)) expect(game, false, `${engine} iPad Ref: ${p}`);
    } finally {
        await ctx.close();
    }
}
