/*
 * The marks on a rendered page (ui-check-specs.mjs runs it on every page): the done tick's
 * contrast; dashed means not tracked and nothing else (docs/game-skins.md, design rules), and a
 * checklist's pictures share one square frame. `expect(game, ok, message)` records a failure.
 */

import { contrast } from './css-colour.mjs';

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
}

/** Dashed means not tracked and nothing else (docs/game-skins.md, design rules). */
async function checkOutlines(page, { game, at, expect }) {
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
