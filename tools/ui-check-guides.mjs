/*
 * The guide tabs at the phone width the demo runs at (GUIDES-11, 13, 14), split from
 * ui-check-specs.mjs. The page is given two guides the PC "saved" (one that can be framed, one
 * that refuses) and the guide's own site is answered offline; `expect(game, ok, message)` records
 * a failure.
 */

const FRAMED = {
    id: 'gframed',
    name: 'Framed guide',
    url: 'https://framed.example.org/guide',
    frame: 'allowed',
    icon: false,
};
const REFUSED = {
    id: 'grefused',
    name: 'Refusing guide',
    url: 'https://refused.example.org/guide',
    frame: 'refused',
    icon: false,
};
const TOUCH_PX = 44;

/** A page of its own, so the other checks' page keeps the list it was loaded with. */
async function openWithGuides(page, game) {
    const guide = await page.context().newPage();
    await guide.route('**/api/guides', route =>
        route.fulfill({
            json: {
                guides: { [game]: [FRAMED, REFUSED] },
                frameOrigins: ['https://framed.example.org', 'https://refused.example.org'],
            },
        }),
    );
    await guide.route('https://framed.example.org/**', route =>
        route.fulfill({ contentType: 'text/html', body: '<p>a guide</p>' }),
    );
    await guide.goto(page.url());
    await guide.waitForSelector(`[data-panel-tab="guide:${FRAMED.id}"]`, { timeout: 15000 });
    /* a spoiler pop-up, where the game has one, comes first */
    await guide
        .getByRole('button', { name: 'Continue' })
        .click({ timeout: 1500 })
        .catch(() => {});
    return guide;
}

/** GUIDES-11: the tabs as measured: a tab per guide, thumb-sized, the + clear of the cog. */
function checkTabs(bar, game, expect) {
    /* GUIDES-11: a tab per guide and a +, each a thumb's size, the + never under the cog */
    expect(game, bar.guides === 2, `${bar.guides} guide tabs, not 2`);
    expect(game, bar.add !== null, 'no + to add a guide');
    for (const t of [...bar.tabs, bar.add].filter(Boolean))
        expect(
            game,
            t.width >= TOUCH_PX - 1 && t.height >= TOUCH_PX - 1,
            `a guide control is ${Math.round(t.width)}x${Math.round(t.height)} px`,
        );
    if (bar.add && bar.cog) {
        const clear = bar.add.right <= bar.cog.left + 1 || bar.add.left >= bar.cog.right - 1;
        expect(
            game,
            clear,
            `the + (${Math.round(bar.add.left)}-${Math.round(bar.add.right)}) sits under the cog (${Math.round(bar.cog.left)}-${Math.round(bar.cog.right)})`,
        );
    }
    expect(game, bar.logoWidth >= TOUCH_PX - 1, `the logo has ${bar.logoWidth}px at 360px`);
}

export async function checkGuides(page, game, expect) {
    const guide = await openWithGuides(page, game);
    try {
        const bar = await guide.evaluate(() => {
            const box = el => {
                const r = el.getBoundingClientRect();
                return { left: r.left, right: r.right, width: r.width, height: r.height };
            };
            const tabs = [...document.querySelectorAll('[data-panel-tab^="guide:"]')];
            const add = document.querySelector('[data-add-guide]');
            /* the row scrolls sideways: the + is reached by scrolling it into view */
            add?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
            const cog = document.querySelector('[data-panel-tab="settings"]');
            const logo = document.querySelector('.fm-topbar-logo');
            return {
                guides: tabs.length,
                tabs: tabs.map(box),
                add: add ? box(add) : null,
                cog: cog ? box(cog) : null,
                logoWidth: logo ? box(logo).width : 0,
                viewport: window.innerWidth,
            };
        });
        checkTabs(bar, game, expect);

        /* GUIDES-11, 13: the guide fills the page in a sandboxed frame, a bar above it */
        await guide.click(`[data-panel-tab="guide:${FRAMED.id}"]`);
        const framed = await guide.evaluate(() => {
            const f = document.querySelector('iframe.guide-frame');
            const r = f?.getBoundingClientRect();
            return {
                sandbox: f?.getAttribute('sandbox') ?? null,
                width: r?.width ?? 0,
                height: r?.height ?? 0,
                viewport: [window.innerWidth, window.innerHeight],
                host: document.querySelector('.guide-host')?.textContent ?? '',
                buttons: [...document.querySelectorAll('.guide-bar .tool-btn')].map(
                    b => b.getBoundingClientRect().height,
                ),
            };
        });
        expect(game, framed.sandbox !== null, 'the guide is not in a sandboxed frame');
        expect(
            game,
            framed.sandbox !== null && !framed.sandbox.includes('allow-top-navigation'),
            'the guide frame may navigate GameSlate',
        );
        expect(game, framed.width >= framed.viewport[0] - 2, `the frame is ${framed.width}px wide`);
        expect(
            game,
            framed.height >= framed.viewport[1] * 0.5,
            `the frame is ${Math.round(framed.height)}px tall`,
        );
        expect(game, framed.host === 'framed.example.org', `the bar names "${framed.host}"`);
        expect(
            game,
            framed.buttons.every(h => h >= TOUCH_PX - 1),
            `a guide bar button is ${Math.min(...framed.buttons)}px tall`,
        );

        /* GUIDES-14: a site that refuses is never a blank frame: a note and the browser */
        await guide.click(`[data-panel-tab="guide:${REFUSED.id}"]`);
        const refused = await guide.evaluate(() => ({
            frames: document.querySelectorAll('iframe.guide-frame').length,
            href: document.querySelector('.guide-refused a')?.getAttribute('href') ?? null,
        }));
        expect(game, refused.frames === 0, 'a site that refuses is in a frame');
        expect(game, refused.href === REFUSED.url, `Open in browser goes to ${refused.href}`);
    } finally {
        await guide.close();
    }
}
