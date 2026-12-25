/*
 * SHELL-53: the rebuild strip is in the page flow, so on any tab it covers no control. Read in
 * the page, on whatever tab is open at phone size: nothing when the strip isn't showing.
 */

import { DEMO_OLDER_MAPS } from './demo-games.mjs';

function measureStrip() {
    const strip = document.querySelector('.rebuild-strip');
    if (!strip || !strip.getClientRects().length) return null;
    const box = strip.getBoundingClientRect();
    const covered = [];
    for (const el of document.querySelectorAll(
        'button, [role="tab"], a[href], [role="button"], summary',
    )) {
        if (strip.contains(el) || !el.getClientRects().length) continue;
        const r = el.getBoundingClientRect();
        const overlaps =
            r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
        if (!overlaps) continue;
        /* painted under the strip: a point of the control inside the strip lands on the strip */
        const x = Math.min(Math.max(r.left + r.width / 2, box.left + 1), box.right - 1);
        const y = Math.min(Math.max(r.top + r.height / 2, box.top + 1), box.bottom - 1);
        if (strip.contains(document.elementFromPoint(x, y)))
            covered.push(
                (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30),
            );
    }
    return { position: window.getComputedStyle(strip).position, covered };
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
    for (const name of strip.covered)
        expect(game, false, `${at} the rebuild strip covers "${name}"`);
}
