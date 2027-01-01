/* Offline checks of the Missions page that need a probe row (ui-check-specs.mjs runs them). */

import { reach, reachedBy } from './demo-reach.mjs';

/*
 * MISSIONS-18: a mission's detail runs under its status, the row's whole width. Few demo games
 * have a mission with a detail, so the check adds one to a real row and measures it.
 */
/** How many Missions pages MISSIONS-18 measured a row on: the demo fails when none did. */
export const detailsMeasured = () => reachedBy('missions').size;

export async function detailSqueezed(page) {
    const found = await page.evaluate(() => {
        const row = [...document.querySelectorAll('.goal-item')].find(
            r => r.getBoundingClientRect().width > 0 && r.querySelector('.goal-item-right'),
        );
        if (!row) return 'none';
        const detail = document.createElement('p');
        detail.className = 'sq-fairy-reward goal-item-detail';
        detail.textContent =
            'A long detail line, long enough to wrap if it were squeezed beside the status.';
        row.querySelector('.goal-item-right').after(detail);
        const d = detail.getBoundingClientRect();
        const status = row.querySelector('.goal-item-right').getBoundingClientRect();
        const main = row.querySelector('.goal-item-main')?.getBoundingClientRect() ?? status;
        detail.remove();
        /* under the title line, from the title's left edge to the status's right edge */
        return d.top < status.bottom - 1 || d.width < status.right - main.left - 2
            ? `a mission's detail is ${Math.round(d.width)} px wide at ${Math.round(d.top)} px, not a full row under its status`
            : null;
    });
    if (found === 'none') return null;
    reach('missions');
    return found;
}
