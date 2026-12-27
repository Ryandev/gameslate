/*
 * The no-game screen (SHELL-23 to SHELL-27) in the offline demo, after the game quits and again
 * when it starts: the stock theme, every tab but Settings disabled (aria-disabled, out of the tab
 * order, a tap does nothing, still readable), only the message in the body, Settings working, and
 * the game's theme and tabs back with no reload.
 */

import { errors as playwrightErrors } from 'playwright';

const STOCK_BG = '#121311'; // styles.css :root --app-bg, the theme every game starts from

/* WCAG relative luminance contrast of two [r, g, b] colours */
const luminance = c => {
    const [r, g, b] = c.map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

/** What the page shows of the game, read in the page. */
const readScreen = () => {
    const tabs = [...document.querySelectorAll('.fm-panel-tabs button')];
    const rgb = css => (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const first = tabs[0];
    const style = first ? window.getComputedStyle(first) : null;
    return {
        inlineBg: document.documentElement.style.getPropertyValue('--app-bg'),
        bg: window.getComputedStyle(document.documentElement).getPropertyValue('--app-bg').trim(),
        logo: document.querySelector('.fm-logo') !== null,
        gameIcons: document.querySelectorAll('img.fm-tab-icon').length,
        tabs: tabs.map(t => ({
            label: t.getAttribute('aria-label'),
            disabled: t.getAttribute('aria-disabled') === 'true',
            tabIndex: t.tabIndex,
        })),
        tabInk: style ? rgb(style.color) : [],
        tabOpacity: style ? Number(style.opacity) : 1,
        /* SHELL-57: the body holds the next steps (a title and three steps), nothing of the game, and
         * on the PC's own page the Connect card, a named extra: counted apart, never as one of the two */
        mainChildren:
            [...(document.querySelector('.fm-main.no-game-steps')?.children ?? [])].filter(
                el => !el.hasAttribute('data-connect-card'),
            ).length || -1,
        connectCards: document.querySelectorAll('.fm-main.no-game-steps > [data-connect-card]')
            .length,
        steps: document.querySelectorAll('.fm-main.no-game-steps ol li').length,
        banner: document.querySelector('.no-game')?.textContent ?? '',
        focus: document.activeElement?.getAttribute('data-panel-tab') ?? null,
    };
};

async function checkNoGameScreen(page, game, expect) {
    const s = await page.evaluate(readScreen);
    expect(
        game,
        s.inlineBg === '',
        `the game's theme is still on the page (--app-bg ${s.inlineBg})`,
    );
    expect(game, s.bg.toLowerCase() === STOCK_BG, `--app-bg is ${s.bg}, not the stock ${STOCK_BG}`);
    expect(game, !s.logo && s.gameIcons === 0, "the game's logo or tab icons are still shown");
    expect(game, s.tabs.length >= 5, `${s.tabs.length} tabs shown with no game`);
    expect(
        game,
        s.tabs.every(t => t.disabled && t.tabIndex === -1),
        `a tab is not disabled: ${JSON.stringify(s.tabs)}`,
    );
    expect(
        game,
        s.mainChildren === 2 && s.steps === 3 && s.connectCards <= 1,
        `the body holds ${s.mainChildren} elements (and ${s.connectCards} Connect cards) and ${s.steps} steps, not the no-game steps and at most the Connect card (SHELL-57)`,
    );
    expect(game, /No game streaming/.test(s.banner), `no message: "${s.banner}"`);
    expect(game, /Last played: \S/.test(s.banner), `no last played game: "${s.banner}"`);
    expect(game, !/not live/.test(s.banner), `the old "(not live)" wording: "${s.banner}"`);

    /* readable: the dimmed tab against the stock background is at least 3:1 (WCAG 1.4.11) */
    const bg = [0x12, 0x13, 0x11];
    const ink = s.tabInk.map((v, i) => Math.round(v * s.tabOpacity + bg[i] * (1 - s.tabOpacity)));
    const ratio = contrast(ink, bg);
    expect(game, ratio >= 3, `a disabled tab's contrast is ${ratio.toFixed(2)}:1, under 3:1`);

    /* neither focusable nor tappable: Tab never lands on one, a tap changes nothing */
    for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab');
        const on = await page.evaluate(() =>
            document.activeElement?.getAttribute('data-panel-tab'),
        );
        expect(
            game,
            on === null || on === 'settings' || on === undefined,
            `Tab focused the ${on} tab`,
        );
    }
    const box = await page.locator('.fm-panel-tabs button').nth(1).boundingBox();
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const after = await page.evaluate(readScreen);
    expect(
        game,
        after.mainChildren === 2 &&
            after.connectCards <= 1 &&
            /No game streaming/.test(after.banner),
        'a tap on a disabled tab changed the screen',
    );

    /* Settings works as usual, and its page leaves the tabs disabled; it stays open until the
     * game returns, as no tab can leave it */
    await page.locator('[data-panel-tab="settings"]').first().click();
    await page
        .waitForFunction(() => document.querySelector('.settings-page') !== null, undefined, {
            timeout: 5000,
        })
        .catch(() => expect(game, false, 'Settings did not open with no game live'));
    const disabled = await page.locator('.fm-panel-tabs button[aria-disabled="true"]').count();
    expect(game, disabled >= 5, 'a tab was enabled while Settings was open');
}

/** The game starts again: its theme and tabs return, on the same page. */
export async function checkGameReturns(page, game, expect) {
    try {
        await page.waitForFunction(
            () =>
                document.querySelector('.no-game') === null &&
                document.querySelectorAll('.fm-panel-tabs button[aria-disabled="true"]').length ===
                    0,
            undefined,
            { timeout: 8000 },
        );
    } catch {
        return expect(game, false, 'the game started again but its tabs did not return');
    }
    const s = await page.evaluate(readScreen);
    expect(game, s.tabs.length >= 1, 'no tabs after the game started again');
}

/* SHELL-31: an empty no-game live region is drawn (never display:none or visibility:hidden, which
 * take it out of the accessibility tree) and takes no room. A stand-in is measured, because the
 * demo never leaves the real one empty. */
export async function checkEmptyRegion(page, game, expect) {
    const m = await page.evaluate(() => {
        const el = document.createElement('div');
        el.className = 'no-game';
        el.setAttribute('role', 'status');
        document.body.append(el);
        const style = window.getComputedStyle(el);
        const out = {
            display: style.display,
            visibility: style.visibility,
            height: el.getBoundingClientRect().height,
        };
        el.remove();
        return out;
    });
    expect(
        game,
        m.display !== 'none' && m.visibility === 'visible',
        `the empty no-game region is hidden (display ${m.display}, visibility ${m.visibility})`,
    );
    expect(game, m.height === 0, `the empty no-game region takes ${m.height}px`);
}

/* No banner while the game streams; once it quits, the no-game screen (SHELL-23 to SHELL-27) and,
 * once it starts again, the game. SIGUSR1 toggles the demo's game (demo-session.mjs). */
export async function checkGameQuits(page, game, demo, expect) {
    expect(game, (await page.locator('.no-game').count()) === 0, 'no-game banner while live');
    /* a checklist sheet left open as the game quits must not outlive it (SHELL-23); the sheets
     * exist only for a pack with collectible sets whose notes are built, so the check runs where
     * the demo has one */
    const sheetButton = page.locator('button[aria-label$=" checklist"]').first();
    const hadSheet = (await sheetButton.count()) > 0;
    if (hadSheet) {
        await sheetButton.click();
        await page.waitForSelector('.collect-sheet', { timeout: 5000 });
    }
    demo.kill('SIGUSR1');
    try {
        await page.waitForSelector('.no-game', { timeout: 5000 });
    } catch (err) {
        if (!(err instanceof playwrightErrors.TimeoutError)) throw err;
        return expect(game, false, 'no "No game streaming" banner after the game quit');
    }
    await checkNoGameScreen(page, game, expect);
    await checkEmptyRegion(page, game, expect);
    /* Settings is open now (checkNoGameScreen): the stopped game's sheet is not drawn over it */
    if (hadSheet) {
        expect(
            game,
            (await page.locator('.collect-sheet').count()) === 0,
            "the stopped game's checklist sheet is drawn with no game live",
        );
    }
    demo.kill('SIGUSR1');
    await checkGameReturns(page, game, expect);
}
