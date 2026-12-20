/* Map pins sit where they point (yarn ui:demo; tools/ui-check-demo.mjs). */

import { openPanel } from './ui-check-nav.mjs';
import { checkPlaceNames } from './ui-check-place-names.mjs';

export { placeNamesUnreached } from './ui-check-place-names.mjs';

/* Each pin's marker sits on its point, label shown or not: the label once took part in centring
 * the pin and moved the marker left by half its width (Mario Kart's item boxes, 2026-12-01). */
export async function checkPinAnchors(page, game, expect) {
    await openPanel(page, 'Map');
    await page.waitForTimeout(300);
    const offsets = await page.$$eval('.map-landmark', els =>
        els
            .filter(e => e.getBoundingClientRect().width > 0)
            .map(e => {
                const box = e.offsetParent.getBoundingClientRect();
                const want = {
                    x: box.left + (parseFloat(e.style.left) / 100) * box.width,
                    y: box.top + (parseFloat(e.style.top) / 100) * box.height,
                };
                const m = e.firstElementChild.getBoundingClientRect();
                return Math.hypot(m.left + m.width / 2 - want.x, m.top + m.height / 2 - want.y);
            }),
    );
    expect(game, offsets.length > 0, 'no pins on the map');
    const worst = Math.max(...offsets);
    expect(game, worst < 3, `a pin's marker is ${worst.toFixed(1)}px off its point`);
    await checkPinHitAreas(page.locator('.map-landmark'), game, expect);
    /* MAP-31: the place names over the same map, which keep off these pins */
    await checkPlaceNames(page, game, expect);
}

/* No shown pin label covers another, or the player's arrow (the label collision pass,
 * packages/web/src/map/map-labels.ts): on Doom's E1M1 two "Secret" labels overlapped and
 * "Player Start" sat under the arrow (docs/ui-polish-notes.md, item 1). */
export async function checkLabelCollisions(page, game, expect) {
    if ((await page.locator('.map-viewport').count()) !== 1) {
        expect(game, false, 'label check: no single .map-viewport on the Map tab');
        return;
    }
    const clashes = await page.$eval('.map-viewport', vp => {
        const box = el => el.getBoundingClientRect();
        const hit = (a, b) =>
            a.left < b.right - 0.5 &&
            b.left < a.right - 0.5 &&
            a.top < b.bottom - 0.5 &&
            b.top < a.bottom - 0.5;
        const tags = [...vp.querySelectorAll('.landmark-tag')].filter(
            t =>
                t.getClientRects().length > 0 && window.getComputedStyle(t).visibility !== 'hidden',
        );
        const player = vp.querySelector('.player-pin');
        const found = [];
        tags.forEach((t, i) => {
            for (const u of tags.slice(i + 1)) {
                if (hit(box(t), box(u))) found.push(`"${t.textContent}" / "${u.textContent}"`);
            }
            if (player && player.style.opacity !== '0' && hit(box(t), box(player))) {
                found.push(`"${t.textContent}" / the player`);
            }
        });
        return found;
    });
    expect(game, clashes.length === 0, `pin labels overlap: ${clashes.join(', ')}`);
}

/* MAP-07: every map pin takes taps across 44 px, however small it's drawn (its ::before). */
export const PIN_HIT_PX = 44;

export async function checkPinHitAreas(pins, game, expect) {
    const sizes = await pins.evaluateAll(els =>
        els.map(el => {
            const s = el.ownerDocument.defaultView.getComputedStyle(el, '::before');
            return Math.min(parseFloat(s.width) || 0, parseFloat(s.height) || 0);
        }),
    );
    expect(
        game,
        sizes.every(px => px >= PIN_HIT_PX),
        `map pins take taps across under ${PIN_HIT_PX} px (${Math.min(...sizes)} px)`,
    );
}
