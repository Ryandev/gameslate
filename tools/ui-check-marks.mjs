/*
 * The marks on a rendered page (ui-check-specs.mjs runs it on every page): the done tick's
 * contrast; dashed means not tracked and nothing else (docs/game-skins.md, design rules), and a
 * checklist's pictures share one square frame. `expect(game, ok, message)` records a failure.
 */

import { contrast } from './css-colour.mjs';
import { openPanel } from './ui-check-nav.mjs';

/** The done tick, the to-do ring and checklist pictures, as drawn. */
export async function checkMarks(page, { game, at, expect }) {
    /* THEME-07: the done tick is text on its green plate, so it needs text contrast */
    for (const { fg, bg } of await page.$$eval('.guide-mark.is-done', marks =>
        marks.map(m => {
            const s = window.getComputedStyle(m);
            return { fg: s.color, bg: s.backgroundColor };
        }),
    ))
        expect(
            game,
            contrast(fg, bg) >= 4.5,
            `${at} a done tick is ${contrast(fg, bg).toFixed(1)}:1 on its plate, under 4.5`,
        );
    await checkOutlines(page, { game, at, expect });
    /* MISSIONS-17: a count's spoken separator is heard, never drawn */
    for (const box of await page.$$eval('.visually-hidden', els =>
        els.map(el => el.getBoundingClientRect()).map(r => ({ w: r.width, h: r.height })),
    ))
        expect(game, box.w <= 1 && box.h <= 1, `${at} text meant only to be heard is drawn`);
}

/** Dashed means not tracked and nothing else (docs/game-skins.md, design rules). */
async function checkOutlines(page, { game, at, expect }) {
    /* design rule 8: anything drawn with a dashed border or outline is a not-tracked state */
    for (const el of await page.$$eval('body *', els =>
        els
            .filter(el => el.getClientRects().length > 0 && !el.classList.contains('is-untracked'))
            .filter(el => window.getComputedStyle(el).visibility !== 'hidden')
            .filter(el => {
                const s = window.getComputedStyle(el);
                const sides = ['Top', 'Right', 'Bottom', 'Left'];
                const side = k =>
                    s[`border${k}Style`] === 'dashed' && parseFloat(s[`border${k}Width`]) > 0;
                return (
                    sides.some(side) ||
                    (s.outlineStyle === 'dashed' && parseFloat(s.outlineWidth) > 0)
                );
            })
            .map(el => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`),
    ))
        expect(game, false, `${at} ${el} is dashed, and dashed means not tracked only`);
    /* MISSIONS-05: a step still to do is a solid ring */
    for (const style of await page.$$eval('.guide-mark.is-not_done', marks =>
        marks.map(m => window.getComputedStyle(m).borderTopStyle),
    ))
        expect(game, style === 'solid', `${at} a to-do ring is drawn ${style}, not solid`);
    /* ITEMS-29: a checklist picture, or the "?" in its place, is one 32 px square frame,
     * dashed only while not tracked */
    for (const p of await page.$$eval('.collect-pic', pics =>
        pics
            .filter(el => el.getClientRects().length > 0)
            .map(el => {
                const box = el.getBoundingClientRect();
                return {
                    w: box.width,
                    h: box.height,
                    dashed: window.getComputedStyle(el).borderTopStyle === 'dashed',
                    untracked: el.classList.contains('is-untracked'),
                    none: el.classList.contains('collect-pic-none'),
                };
            }),
    )) {
        const what = p.none ? 'a "no picture" frame' : 'a checklist picture';
        expect(
            game,
            Math.round(p.w) === 32 && Math.round(p.h) === 32,
            `${at} ${what} is ${p.w}x${p.h}, not 32 px square`,
        );
        expect(
            game,
            p.dashed === p.untracked,
            `${at} ${what} is ${p.dashed ? '' : 'not '}dashed while ${p.untracked ? '' : 'not '}untracked`,
        );
    }
}

/* Opens Inventory's options and flips one, closing them again. */
async function toggleInventoryOption(page, label) {
    const options = page.locator('button[aria-label="Inventory panel options"]:visible').first();
    await options.click();
    await page.getByText(label, { exact: true }).click();
    await options.click();
    await page.waitForTimeout(200);
}

const FACT_ORDER = ['Where', 'Needs', 'Reward'];

/*
 * ITEMS-32: an opened row's facts each on a line of their own, under a label in one column, in
 * the order Where, Needs, Reward. Opens the list's first row; returns 1 when it had facts to
 * measure, so the run can fail when no game's row had any.
 */
async function checkRowFacts(page, { game, list, expect }) {
    await page.locator('.collect-row-head').first().click();
    await page.waitForTimeout(150);
    const lines = await page.$$eval('.collect-row.is-open .collect-facts > dt', dts =>
        dts.map(dt => {
            const label = dt.getBoundingClientRect();
            const fact = dt.nextElementSibling?.getBoundingClientRect();
            return { text: dt.textContent, top: label.top, left: label.left, factTop: fact?.top };
        }),
    );
    if (lines.length === 0) return 0;
    const order = lines.map(l => l.text);
    expect(
        game,
        order.every((t, i) => FACT_ORDER.indexOf(t) > (i ? FACT_ORDER.indexOf(order[i - 1]) : -1)),
        `Inventory (${list}): a row's facts read ${order.join(', ')}, not Where, Needs, Reward`,
    ); /* ITEMS-32 */
    lines.forEach((l, i) => {
        expect(
            game,
            i === 0 || l.top > lines[i - 1].factTop,
            `Inventory (${list}): ${l.text} isn't on a line of its own`,
        ); /* ITEMS-32 */
        expect(
            game,
            Math.abs(l.left - lines[0].left) < 1 && Math.abs(l.top - l.factTop) < 12,
            `Inventory (${list}): ${l.text}'s label isn't in the label column beside its fact`,
        ); /* ITEMS-32 */
    });
    return 1;
}

/* Every checklist Inventory offers, opened in turn with all its rows listed. */
async function checkEachChecklist(page, { game, expect }) {
    const buttons = page.locator('button[aria-label$=" checklist"]:visible');
    const count = await buttons.count();
    let facts = 0;
    for (let i = 0; i < count; i++) {
        const list = await buttons.nth(i).getAttribute('aria-label');
        await buttons.nth(i).click();
        const all = page.locator('.collect-sheet .d-pill', { hasText: /^All$/ });
        if (await all.count()) await all.click();
        await page.waitForTimeout(200);
        const rows = await page.locator('.collect-row').count();
        expect(game, rows > 0, `Inventory: the ${list} lists no rows`);
        await checkMarks(page, { game, at: `Inventory (${list}):`, expect });
        facts += await checkRowFacts(page, { game, list, expect });
        await page.click('button[aria-label="Close checklist"]');
        await page.waitForTimeout(200);
    }
    return { count, facts };
}

/* ITEMS-12: a slot not found yet, hidden, is an empty place with a solid edge, sunk in the page */
async function checkBlankSlots(page, { game, expect }) {
    await toggleInventoryOption(page, 'Hide items not found yet');
    try {
        const blanks = await page.$$eval('.mm-mask-slot.is-blank', slots =>
            slots.map(el => {
                const s = window.getComputedStyle(el);
                return { edge: s.borderTopStyle, sunk: s.boxShadow.includes('inset') };
            }),
        );
        expect(game, blanks.length > 0, 'Inventory: "Hide items not found yet" drew no empty slot');
        for (const b of blanks)
            expect(
                game,
                b.edge === 'solid' && b.sunk,
                `Inventory: an empty slot is drawn ${b.edge}${b.sunk ? '' : ', not sunk'}`,
            );
        await checkMarks(page, { game, at: 'Inventory (items not found hidden):', expect });
    } finally {
        await toggleInventoryOption(page, 'Hide items not found yet');
    }
}

/**
 * The marks where the pages alone don't show them: every checklist Inventory opens, and Inventory
 * with "Hide items not found yet" on, so a slot not found yet is drawn empty (ITEMS-12, ITEMS-29).
 * The demo's packs give real checklists: no picture is extracted, so their rows carry the plain
 * dot or the unknown mark. Returns what it reached, so the run can fail when no game had either.
 */
export async function checkChecklistMarks(page, { game, expect }) {
    await openPanel(page, 'Inventory');
    await page.waitForTimeout(300);
    const { count: checklists, facts } = await checkEachChecklist(page, { game, expect });
    const missing = await page.locator('.mm-mask-slot.is-missing').count();
    if (missing > 0) await checkBlankSlots(page, { game, expect });
    return { checklists, rowFacts: facts, blankSlots: missing > 0 ? 1 : 0 };
}
