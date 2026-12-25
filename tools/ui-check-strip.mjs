/*
 * SHELL-53: the rebuild strip is in the page flow, so on any tab it covers no control. Read in
 * the page, on whatever tab is open at phone size: nothing when the strip isn't showing.
 */

import { DEMO_OLDER_MAPS } from './demo-games.mjs';

/**
 * What the strip covers, given the boxes read in the page. The page scrolls inside `.fm-main`,
 * a flex sibling that starts where the strip ends, so a control inside it that has scrolled up
 * is clipped at the strip's edge, not covered (it overlaps the strip's box only because it is
 * out of sight). So: the page must begin at or below the strip, and no control outside the page
 * may sit on the strip.
 */
export function stripCovers(strip, main, controls) {
    const covered = [];
    if (!main || main.top < strip.bottom - 0.5)
        covered.push('the page, which starts under the strip');
    for (const { name, rect: r, inMain } of controls) {
        const overlaps =
            r.left < strip.right &&
            r.right > strip.left &&
            r.top < strip.bottom &&
            r.bottom > strip.top;
        if (overlaps && !inMain) covered.push(name);
    }
    return covered;
}

function measureStrip() {
    const strip = document.querySelector('.rebuild-strip');
    if (!strip || !strip.getClientRects().length) return null;
    const main = document.querySelector('main.fm-main');
    const controls = [
        ...document.querySelectorAll('button, [role="tab"], a[href], [role="button"], summary'),
    ]
        .filter(el => !strip.contains(el) && el.getClientRects().length)
        .map(el => ({
            name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30),
            rect: el.getBoundingClientRect().toJSON(),
            inMain: Boolean(main?.contains(el)),
        }));
    return {
        position: window.getComputedStyle(strip).position,
        strip: strip.getBoundingClientRect().toJSON(),
        main: main?.getBoundingClientRect().toJSON() ?? null,
        controls,
    };
}

/* the games whose pages showed the strip at least once this run */
const seenIn = new Set();

/**
 * The run's failures for a game that should show the strip and never did (a run over some games
 * is excused): the check above does nothing when no strip shows, so this is what makes it count.
 */
export function stripUnseen(onlyGames, seen, wanted) {
    if (onlyGames) return [];
    return wanted
        .filter(game => !seen.has(game))
        .map(game => `ui-check-strip never saw the rebuild strip in ${game}, whose maps are older`);
}

/** The run's failures for the demo games with older maps (DEMO_OLDER_MAPS) that never showed it. */
export const stripMissed = onlyGames =>
    stripUnseen(onlyGames, seenIn, Object.keys(DEMO_OLDER_MAPS));

/** Records a failure when the strip, showing, is fixed over the page or sits on a control. */
export async function checkRebuildStrip(page, { game, at, expect }) {
    const strip = await page.evaluate(measureStrip);
    if (!strip) return;
    seenIn.add(game);
    expect(
        game,
        ['static', 'relative'].includes(strip.position),
        `${at} the rebuild strip is ${strip.position}, not in the page flow`,
    );
    for (const name of stripCovers(strip.strip, strip.main, strip.controls))
        expect(game, false, `${at} the rebuild strip covers "${name}"`);
}
