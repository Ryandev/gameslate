/*
 * DEMO-39 in the demo page check (tools/ui-check-demo-page.mjs, through attractThenStart): Freedoom 1's second reel, DEMO2,
 * is a three-player co-op game (E2M4), and while it plays the app's Map draws the two other
 * marines as Player 2 and Player 3 and follows them. The reels cycle with nobody pressing
 * anything: DEMO1 (about 3 minutes 23 seconds) and a picture come first, so this waits for the
 * co-op reel rather than skipping to it.
 */

/* DEMO1's length (7117 tics at 35 a second, from the WAD's demo lump) and the pages between,
 * with room for a loaded machine */
const COOP_REEL_MS = 330_000;
/* how long the marines are watched for moving: they run from the start at once */
const WATCH_MS = 8000;

const partnersShown = page =>
    page.evaluate(() =>
        [...document.querySelectorAll('#app .partner-pin')].map(pin => ({
            label: pin.querySelector('.partner-tag')?.textContent ?? '',
            at: pin.getAttribute('style') ?? '',
            tag: pin.querySelector('.partner-tag')?.getBoundingClientRect().toJSON(),
            mark: pin.querySelector('.partner-mark')?.getBoundingClientRect().toJSON(),
            hidden: pin.dataset.labelSide === 'hidden',
        })),
    );

/** DEMO-39: the co-op reel's other marines on the Map, moving. Needs the Map on screen. */
export async function coopReelShown(page, expect, dumpPage) {
    const reached = await page
        .waitForFunction(
            () => document.querySelectorAll('#app .partner-pin').length >= 2,
            undefined,
            { timeout: COOP_REEL_MS, polling: 1000 },
        )
        .then(
            () => true,
            () => false,
        );
    expect(reached, "DEMO-39: during Freedoom's co-op reel the Map drew no two other marines");
    if (!reached) {
        await dumpPage(page, 'coop-reel-no-partners');
        return;
    }
    const first = await partnersShown(page);
    const labels = first.map(p => p.label).sort();
    expect(
        JSON.stringify(labels) === JSON.stringify(['Player 2', 'Player 3']),
        `DEMO-39: the co-op reel's marines are labelled ${JSON.stringify(labels)}`,
    );
    /* COOP-07: they spawn together; neither label covers the other's label or mark */
    const covers = (a, b) =>
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const [a, b] = first;
    expect(
        a.hidden ||
            b.hidden ||
            (!covers(a.tag, b.tag) && !covers(a.tag, b.mark) && !covers(b.tag, a.mark)),
        "COOP-07: on the co-op reel one partner's label covers the other's label or mark",
    );
    await page.waitForTimeout(WATCH_MS);
    const later = await partnersShown(page);
    const moved = first.filter(p => later.some(q => q.label === p.label && q.at !== p.at));
    expect(
        moved.length > 0,
        `DEMO-39: the co-op reel's marines did not move on the Map in ${WATCH_MS / 1000} s`,
    );
}
