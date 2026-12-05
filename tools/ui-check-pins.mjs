/* Map pins sit where they point (yarn ui:demo; tools/ui-check-demo.mjs). */

/* Each pin's marker sits on its point, label shown or not: the label once took part in centring
 * the pin and moved the marker left by half its width (Mario Kart's item boxes, 2026-12-01). */
export async function checkPinAnchors(page, game, expect) {
    await page.click(".fm-tab:has-text('Map')");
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
}
