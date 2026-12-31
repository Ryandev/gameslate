/** The games Windows reads, alone on the front page's list (docs/specs/site.md, SITE-49), part of
 * ui-check-site.mjs and ui-check-site-phone.mjs. */

/* what of the list can be seen: each system with its number, and each game under it that Windows doesn't read */
const seen = page =>
    page.evaluate(() => {
        const shown = selector =>
            [...document.querySelectorAll(selector)].filter(e => e.getClientRects().length > 0);
        return {
            systems: shown('.sys details').map(
                d =>
                    `${d.querySelector('.sn').textContent} ${d.querySelector('.num').textContent} ${d.open}`,
            ),
            games: shown('.sys li').length,
            others: shown('.sys li:not(.win)').length,
            top: document.querySelector('.sys').scrollTop,
            wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
    });

export async function checkWindowsOnly(page, at, expect) {
    const { all, wanted } = await page.evaluate(() => ({
        all: document.querySelectorAll('.sys li').length,
        wanted: document.querySelectorAll('.sys li.win').length,
    }));
    expect(wanted > 0 && wanted < all, `SITE-49: ${at}: ${wanted} of ${all} games marked`);
    const press = async name => {
        const button = page.locator('.pick button', { hasText: name });
        const box = await button.boundingBox();
        expect(box.height >= 44, `SITE-49: ${at}: "${name}" is ${box.height} px tall`);
        await button.click();
        return button.getAttribute('aria-pressed');
    };
    const before = await seen(page);
    /* a list read to its end starts at the top again */
    await page.evaluate(() => {
        document.querySelector('.sys').scrollTop = 1e6;
    });
    const pressed = await press('on Windows');
    const few = await seen(page);
    expect(
        pressed === 'true' && few.games === wanted && few.others === 0,
        `SITE-49: ${at}: wanted ${wanted} games, all read on Windows: ${JSON.stringify(few)}`,
    );
    const summed = few.systems.reduce((sum, s) => sum + Number(/ (\d+) true$/.exec(s)?.[1]), 0);
    expect(summed === wanted, `SITE-49: ${at}: the systems' numbers: ${few.systems}`);
    expect(few.top === 0 && few.wide <= 0, `SITE-49: ${at}: moved: ${JSON.stringify(few)}`);
    await press('All games');
    const after = await seen(page);
    expect(
        JSON.stringify(after) === JSON.stringify(before),
        `SITE-49: ${at}: "All games" left ${JSON.stringify(after)}, not ${JSON.stringify(before)}`,
    );
}
