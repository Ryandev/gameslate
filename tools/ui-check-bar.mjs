/*
 * The top bar's criteria at the phone width the demo runs at (SHELL-03, 04, 09, 13, 16, 74, 75, 80), split from
 * ui-check-specs.mjs. `expect(game, ok, message)` records a failure.
 */
/* SHELL-16's bounds come from the sdk, which holds plugin themes to the same ones (themeProblems);
 * Node strips the file's types, and its only import is a type */
import { TAB_PLATE_LIFT as PLATE_LIFT } from '../packages/sdk/src/theme/colours.ts';
import { contrast } from './css-colour.mjs';
import { withChat } from './demo-ai.mjs';
import { openPanel, PANEL_LABEL } from './ui-check-nav.mjs';
import { checkTitleStrips } from './ui-check-titles.mjs';

const PHONE_WIDTHS = [320, 360, 375, 390, 400];
const WIDE_WIDTHS = [402, 414, 430];
/* a picture the shape of a game's logo: the demo has no game art */
const LOGO =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='38'/%3E";
/* a box is measured to a fraction of a pixel */
const SLACK_PX = 0.5;

/** The names of the tabs that don't stand whole inside the row of tabs. Runs in the page. */
const cutTabs = page =>
    page.evaluate(slack => {
        const row = document.querySelector('.fm-panel-tabs');
        row.scrollLeft = 0;
        const r = row.getBoundingClientRect();
        return [...row.querySelectorAll('.fm-tab')]
            .filter(t => {
                const b = t.getBoundingClientRect();
                return b.width === 0 || b.left < r.left - slack || b.right > r.right + slack;
            })
            .map(t => t.getAttribute('aria-label'));
    }, SLACK_PX);

/** The width of the logo's picture as drawn: one that is not drawn is clipped to 1 px. Runs in the page. */
const logoWidth = page =>
    page.evaluate(
        () => document.querySelector('.fm-topbar-logo img').getBoundingClientRect().width,
    );

/** SHELL-74, SHELL-75 and SHELL-80: every tab whole on a phone, with no guide open, with no logo and with one. */
async function checkTabsFit(page, game, expect) {
    const size = page.viewportSize();
    const setLogo = src =>
        page.evaluate(to => {
            const box = document.querySelector('.fm-topbar-logo');
            box.replaceChildren();
            if (!to) return;
            const img = document.createElement('img');
            img.className = 'fm-logo';
            img.src = to;
            box.append(img);
        }, src);
    const hasLogo = await page.locator('.fm-topbar-logo img').count();
    expect(game, hasLogo === 0, 'the demo game has a logo of its own: SHELL-74 needs one without');
    if (hasLogo) return;
    /* Chat is on the bar only with an AI set up (SETTINGS-867): the five tabs these criteria are about need one */
    await withChat(page, { game, expect }, () =>
        checkFiveTabs({ page, game, expect, size, setLogo }),
    );
}

async function checkFiveTabs({ page, game, expect, size, setLogo }) {
    for (const width of PHONE_WIDTHS) {
        await page.setViewportSize({ ...size, width });
        const cut = await cutTabs(page);
        expect(game, cut.length === 0, `no logo, ${width} px: tabs cut off: ${cut.join(', ')}`);
        /* SHELL-80: with a logo mounted the tabs are whole as well, and the logo is not drawn */
        await setLogo(LOGO);
        const five = (await page.locator('.fm-panel-tabs .fm-tab').count()) >= 5;
        expect(game, five, 'the bar has fewer than five tabs: SHELL-80 has nothing to hold');
        const cutByLogo = await cutTabs(page);
        expect(
            game,
            cutByLogo.length === 0,
            `a logo, ${width} px: tabs cut off: ${cutByLogo.join(', ')}`,
        );
        const drawn = await logoWidth(page);
        expect(game, drawn <= 1, `a logo, ${width} px: still drawn, ${drawn} px wide`);
        await setLogo(null);
    }
    /* SHELL-80: from 402 px the logo shows and the five tabs are whole beside it: nothing jumps there */
    for (const width of WIDE_WIDTHS) {
        await page.setViewportSize({ ...size, width });
        await setLogo(LOGO);
        const cut = await cutTabs(page);
        expect(game, cut.length === 0, `a logo, ${width} px: tabs cut off: ${cut.join(', ')}`);
        const drawn = await logoWidth(page);
        expect(game, drawn > 1, `a logo, ${width} px: not drawn`);
        await setLogo(null);
    }
    await page.setViewportSize(size);
}

/** The bar at the phone width the demo runs at (360 px). */
export async function checkBar(page, game, expect) {
    await openPanel(page, PANEL_LABEL.inventory);
    await checkTabsFit(page, game, expect);
    const bar = await page.evaluate(() => {
        const tabs = [...document.querySelectorAll('.fm-tab')];
        const icons = tabs.map(t => t.querySelector('img, svg')).filter(Boolean);
        /* the logo's place, not its picture: the demo has no game art, so the place is given
         * something to hold (an empty one is the tabs', SHELL-74) */
        const place = document.querySelector('.fm-topbar-logo');
        const holder = place.appendChild(document.createElement('i'));
        const logo = place.getBoundingClientRect().width > 0;
        holder.remove();
        return {
            logo,
            names: tabs.map(t => t.textContent.trim()).filter(Boolean),
            iconPx: icons.map(i => Math.round(i.getBoundingClientRect().width)),
            dimmed: icons.filter(i => {
                const s = window.getComputedStyle(i);
                return Number(s.opacity) < 1 || s.filter !== 'none';
            }).length,
            /* SHELL-16: the current tab's plate, and what the bar shows behind it */
            plate: (() => {
                const active = document.querySelector('.fm-tab.active');
                if (!active) return null;
                const opaque = el => {
                    for (let e = el; e; e = e.parentElement) {
                        const c = window.getComputedStyle(e).backgroundColor;
                        if (!/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c;
                    }
                    return 'rgb(0, 0, 0)';
                };
                return { fill: opaque(active), behind: opaque(active.parentElement) };
            })(),
        };
    });
    /* SHELL-04: at 360 px the logo still has its place */
    expect(game, bar.logo, 'the logo has no room at 360px');
    /* SHELL-03: no tab carries a name */
    expect(game, bar.names.length === 0, `tabs show names: ${bar.names.join(', ')}`);
    /* SHELL-13: 28 px icons, none greyed or faded */
    expect(
        game,
        bar.iconPx.every(px => px === 28),
        `tab icons are ${bar.iconPx.join('/')} px`,
    );
    expect(game, bar.dimmed === 0, `${bar.dimmed} tab icons are faded`);
    /* SHELL-16: a gentle plate, seen but quiet beside an icon in the trim's own colour */
    expect(game, bar.plate !== null, 'no tab is marked current');
    if (bar.plate) {
        const lift = contrast(bar.plate.fill, bar.plate.behind);
        expect(
            game,
            lift >= PLATE_LIFT.min && lift <= PLATE_LIFT.max,
            `the current tab's plate stands ${lift.toFixed(2)}:1 off the bar (${PLATE_LIFT.min}-${PLATE_LIFT.max} wanted)`,
        );
    }
    await checkTitleStrips(page, game, expect);
    /* SHELL-09: a sideways drag across the page doesn't change it */
    const box = page.viewportSize();
    await page.mouse.move(box.width - 30, box.height / 2);
    await page.mouse.down();
    await page.mouse.move(30, box.height / 2, { steps: 8 });
    await page.mouse.up();
    const still = await page.locator('[data-panel-tab="inventory"][aria-current="page"]').count();
    expect(game, still === 1, 'a swipe changed the page');
}
