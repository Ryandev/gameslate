/*
 * SHELL-53: the rebuild strip is in the page flow, so on any tab it covers no control. Read in
 * the page, on whatever tab is open at phone size: nothing when the strip isn't showing.
 */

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

/** Records a failure when the strip, showing, is fixed over the page or sits on a control. */
export async function checkRebuildStrip(page, { game, at, expect }) {
    const strip = await page.evaluate(measureStrip);
    if (!strip) return;
    expect(
        game,
        ['static', 'relative'].includes(strip.position),
        `${at} the rebuild strip is ${strip.position}, not in the page flow`,
    );
    for (const name of strip.covered)
        expect(game, false, `${at} the rebuild strip covers "${name}"`);
}
