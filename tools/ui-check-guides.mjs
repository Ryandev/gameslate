import {
    DEMO_FRAMED_GUIDE as FRAMED,
    DEMO_GUIDE_GAME,
    DEMO_REFUSED_GUIDE as REFUSED,
} from './demo-games.mjs';

/*
 * The guide tabs at the phone width the demo runs at (GUIDES-11, 13, 14), split from
 * ui-check-specs.mjs. The demo PC has saved two guides (one that can be framed, one that refuses)
 * for a game no demo plays (demo-games.mjs), so the page is served the policy that frames them;
 * this check's page lends them to the game in front, and the framed guide's site is answered
 * offline. `expect(game, ok, message)` records a failure.
 */

const TOUCH_PX = 44;
/** the text the framed guide's offline page holds, read back from inside the frame */
const FRAMED_TEXT = 'the framed guide loaded';
/* room for a loaded machine: the frame's page is answered offline, so this is never the network */
const FRAME_LOAD_MS = 15000;

/** A page of its own, so the other checks' page keeps the list it was loaded with. */
async function openWithGuides(page, game) {
    /* the PC's own answer (its guides and the origins a page may frame), the saved guides moved
     * to the game in front; read first, so a seed that went missing fails here and says so */
    const saved = await (await page.request.get(new URL('/api/guides', page.url()).href)).json();
    const lent = saved.guides[DEMO_GUIDE_GAME];
    if (!lent) throw new Error(`the demo PC has no guides saved for ${DEMO_GUIDE_GAME}`);
    const guide = await page.context().newPage();
    await guide.route('**/api/guides', route =>
        route.fulfill({ json: { guides: { [game]: lent }, frameOrigins: saved.frameOrigins } }),
    );
    await guide.route(`${new URL(FRAMED.url).origin}/**`, route =>
        route.fulfill({ contentType: 'text/html', body: `<p>${FRAMED_TEXT}</p>` }),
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

/** GUIDES-06, 13: the guide's own page shows inside the frame. A `frame-src` that leaves the
 * guide out still draws the frame element, at its size, with the browser's error page in it. */
async function framedPageLoads(guide) {
    try {
        await guide
            .frameLocator('iframe.guide-frame')
            .getByText(FRAMED_TEXT)
            .waitFor({ timeout: FRAME_LOAD_MS });
        return true;
    } catch {
        return false;
    }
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
        /* measured as the page loads, before anything scrolls: beside the cog, left of it, on screen */
        const clear = bar.add.right <= bar.cog.left + 1 && bar.add.left >= 0;
        expect(
            game,
            clear && bar.add.right <= bar.viewport,
            `the + (${Math.round(bar.add.left)}-${Math.round(bar.add.right)}) is not clear of the cog (${Math.round(bar.cog.left)}-${Math.round(bar.cog.right)}) on a ${bar.viewport}px screen`,
        );
    }
    /* SHELL-80: at 360 px the logo gives its room to the tabs */
    expect(game, bar.logoWidth < 1, `the logo still has ${bar.logoWidth}px at 360px`);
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
            const cog = document.querySelector('[data-panel-tab="settings"]');
            const logo = document.querySelector('.fm-topbar-logo');
            /* the demo has no game art: something to hold, or its place is the tabs' (SHELL-74) */
            logo?.append(document.createElement('i'));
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
            await framedPageLoads(guide),
            `the guide's page did not load in its frame within ${FRAME_LOAD_MS / 1000} s (frame-src?)`,
        );
        expect(
            game,
            framed.sandbox !== null && !framed.sandbox.includes('allow-top-navigation'),
            'the guide frame may navigate Mabel',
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
