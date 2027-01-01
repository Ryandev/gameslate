/** The front page's list by system (docs/specs/site.md, SITE-48, 49), part of ui-check-site.mjs and
 * ui-check-site-phone.mjs. */

/* what of the list can be seen: each console with its number, and the games under them */
const seen = page =>
    page.evaluate(() => {
        const shown = selector =>
            [...document.querySelectorAll(selector)].filter(e => e.getClientRects().length > 0);
        return {
            consoles: shown('.sys details').map(
                d =>
                    `${d.querySelector('.sn').textContent} ${d.querySelector('.num').textContent} ${d.open}`,
            ),
            games: shown('.sys li').map(li => li.querySelector('a').dataset.game),
            top: document.querySelector('.sys').scrollTop,
            wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
    });

/* the icons as drawn: solid, and of a size to be told apart */
const badIcons = page =>
    page.evaluate(() =>
        [...document.querySelectorAll('.pick svg, .sys li small svg')]
            .filter(e => e.getClientRects().length > 0)
            .filter(e => {
                const { fill, stroke } = window.getComputedStyle(e);
                return fill === 'none' || stroke !== 'none' || e.getBoundingClientRect().width < 16;
            })
            .map(e => e.closest('button, li').textContent),
    );

/* a game's name, and what it needs, whole in its own row and clear of the stars (SITE-53) */
const badRows = page =>
    page.evaluate(() =>
        [...document.querySelectorAll('.sys li a')]
            .filter(a => a.getClientRects().length > 0)
            .filter(a => {
                const row = a.getBoundingClientRect();
                const stars = a.querySelector('.stars').getBoundingClientRect();
                return [...a.querySelectorAll('span, .next')].some(e => {
                    if (e.matches('.stars')) return false;
                    const range = document.createRange();
                    range.selectNodeContents(e);
                    const text = range.getBoundingClientRect();
                    const out = text.right > stars.left || text.left < row.left;
                    return text.width === 0 || out || text.bottom > row.bottom;
                });
            })
            .map(a => a.dataset.game),
    );

export async function checkSystems(page, at, expect) {
    const reads = system =>
        page.evaluate(
            s =>
                [...document.querySelectorAll('.sys li')]
                    .filter(li => li.dataset.on.split(' ').includes(s))
                    .map(li => li.querySelector('a').dataset.game),
            system,
        );
    const total = await page.locator('.sys li').count();
    const windows = await reads('windows');
    expect(
        windows.length > 0 && windows.length < total,
        `SITE-49: ${at}: ${windows.length} of ${total} games marked for Windows`,
    );
    const press = async name => {
        const button = page.locator('.pick').getByRole('button', { name, exact: true });
        const box = await button.boundingBox();
        expect(box?.height >= 44, `SITE-49: ${at}: "${name}" is ${box?.height} px tall`);
        await button.click();
        const pressed = await page
            .locator('.pick [aria-pressed="true"]')
            .evaluateAll(on => on.map(b => b.textContent));
        expect(pressed.join() === name, `SITE-49: ${at}: "${name}" pressed, chosen: ${pressed}`);
    };
    const before = await seen(page);
    /* from Windows straight to Linux too: neither may keep the other's games away */
    for (const [name, wanted] of [
        ['Windows', windows],
        ['Linux', await reads('linux')],
    ]) {
        /* a list read to its end starts at the top again */
        await page.evaluate(() => {
            document.querySelector('.sys').scrollTop = 1e6;
        });
        await press(name);
        const few = await seen(page);
        expect(
            JSON.stringify(few.games) === JSON.stringify(wanted),
            `SITE-49: ${at}: ${name} shows ${few.games.length} games, wanted ${wanted.length}`,
        );
        const summed = few.consoles.reduce((n, c) => n + Number(/ (\d+) true$/.exec(c)?.[1]), 0);
        expect(summed === wanted.length, `SITE-49: ${at}: ${name}'s numbers: ${few.consoles}`);
        expect(few.top === 0 && few.wide <= 0, `SITE-49: ${at}: moved: ${few.top}, ${few.wide}`);
        const bad = await badIcons(page);
        expect(bad.length === 0, `SITE-48: ${at}: icons not solid or too small: ${bad}`);
        const cut = await badRows(page);
        expect(cut.length === 0, `SITE-53: ${at}: ${name}: words out of their row: ${cut}`);
    }
    await press('All');
    const after = await seen(page);
    expect(
        JSON.stringify(after) === JSON.stringify(before),
        `SITE-49: ${at}: "All" left ${JSON.stringify(after)}, not ${JSON.stringify(before)}`,
    );
}
