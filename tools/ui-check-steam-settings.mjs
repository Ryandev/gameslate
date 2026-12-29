/*
 * STEAMENTRY-18 to 20 in the browser: Settings worked by the keyboard alone (a pad's moves and its A
 * arrive as these keys), at 1280 x 800 and at a TV's 1920 x 1080, in an ordinary browser and as the
 * Steam entry opens it (`?steam`); in Chromium and WebKit.
 *   18  every page opened by Enter has its first control in focus (the way back where the page has
 *       none), and the arrows reach every control the page has;
 *   19  the first focus on opening is the first item of the list, never a toast or banner above it;
 *   20  a switch pressed by Enter, the PC answering and the page drawing itself again, is still in
 *       focus.
 * The judge is `steamSettingsProblems`, tested in `tests/ui-check-steam-settings.test.ts`. A run
 * that never met its subject (no page to open, no switch that changed) fails, and says so.
 */

import { closeRouted } from './close-routed.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { SETTINGS_PAGE_IDS } from './ui-check-nav.mjs';

const SIZES = [
    { name: '1280x800', width: 1280, height: 800 },
    { name: '1920x1080', width: 1920, height: 1080 },
];
const MODES = [
    { name: 'an ordinary browser', search: '' },
    { name: 'the Steam entry', search: '?steam' },
];
const STEP_MS = 10_000;
const MOST_PAGES = 5;
const SWITCH = 'Let other devices on this network connect';
const MAX_KEYS = 150;

/** What the page measured of each Settings page opened by Enter and of the first focus, and of the
 * switch pressed: `first`, `pages` ({ id, focus: 'control' | 'way-back' | 'none' | 'other',
 * controls, reached }) and `sw` ({ found, changed, kept }). Returns the problems, none when well. */
export function steamSettingsProblems(label, m) {
    const problems = [];
    if (m.first.inBanner)
        problems.push(`${label}: a toast or banner has the focus when Settings opens`);
    else if (!m.first.onFirstItem)
        problems.push(`${label}: the first item of the list is not in focus when Settings opens`);
    if (m.pages.length < MOST_PAGES)
        problems.push(
            `${label}: the check never met its subject: only ${m.pages.length} pages opened`,
        );
    for (const p of m.pages) {
        if (p.focus === 'none')
            problems.push(`${label}: ${p.id}: nothing is in focus once it has loaded`);
        else if (p.focus === 'other')
            problems.push(`${label}: ${p.id}: the focus is not on the page's first control`);
        if (p.reached < p.controls)
            problems.push(
                `${label}: ${p.id}: the arrows reach ${p.reached} of its ${p.controls} controls`,
            );
    }
    if (!m.sw.found || !m.sw.changed)
        problems.push(
            `${label}: the check never met its subject: the switch ${m.sw.found ? 'did not change' : 'was not found'}`,
        );
    else if (!m.sw.kept) problems.push(`${label}: the focus left the switch after the PC answered`);
    return problems;
}

/** Run in the page: Settings' own controls, as the arrows see them (visible, in page order). */
function readControls() {
    const FOCUSABLE =
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
    const shut = el => el.closest('[hidden], [inert], [aria-hidden="true"]') !== null;
    const own = scope =>
        [...(scope?.querySelectorAll(FOCUSABLE) ?? [])].filter(
            el => !shut(el) && el.getClientRects().length > 0,
        );
    const page = document.querySelector('.settings-own');
    const body = document.querySelector('.settings-card-body');
    const crumbs = document.querySelector('.settings-crumbs');
    const active = document.activeElement;
    const mine = own(body);
    const focus = (() => {
        if (!active || active === document.body) return 'none';
        if (mine.length > 0) {
            /* a group of choices takes the focus on the one chosen */
            const group =
                active.type === 'radio' && mine[0].type === 'radio' && active.name === mine[0].name;
            return mine[0] === active || group ? 'control' : 'other';
        }
        return own(crumbs)[0] === active ? 'way-back' : 'other';
    })();
    return {
        controls: mine.length,
        focus,
        index: mine.indexOf(active),
        first: {
            inBanner: active?.closest('[data-banners]') != null,
            onFirstItem: own(page)[0] === active,
        },
    };
}

async function reach(what, step) {
    try {
        await step();
    } catch (err) {
        throw new Error(
            `the steam-settings check never met its subject: ${what} was not reached (${err.message.split('\n')[0]})`,
        );
    }
}

/* every control of the page the arrows reach, from where the focus is: Down, then Up from there */
async function arrowsReach(page, controls) {
    const seen = new Set();
    const start = await page.evaluate(readControls);
    if (start.index >= 0) seen.add(start.index);
    for (const key of ['ArrowDown', 'ArrowUp']) {
        for (let i = 0; i < MAX_KEYS; i++) {
            await page.keyboard.press(key);
            const now = await page.evaluate(readControls);
            if (now.index < 0 || (seen.has(now.index) && i > controls)) break;
            seen.add(now.index);
        }
        if (key === 'ArrowDown' && start.index >= 0) {
            /* back to where it began, for the Up pass */
            for (let i = 0; i < MAX_KEYS; i++) {
                const now = await page.evaluate(readControls);
                if (now.index === start.index) break;
                await page.keyboard.press('ArrowUp');
            }
        }
    }
    return seen.size;
}

async function measurePages(page) {
    const pages = [];
    const ids = await page.$$eval('.settings-row[data-page]', rows =>
        rows.map(r => r.getAttribute('data-page')),
    );
    for (const id of ids.filter(i => SETTINGS_PAGE_IDS.includes(i))) {
        const row = page.locator(`.settings-row[data-page="${id}"]`);
        await row.focus();
        await page.keyboard.press('Enter');
        await page.locator('.settings-card').waitFor();
        await page.waitForTimeout(700);
        const at = await page.evaluate(readControls);
        const reached = await arrowsReach(page, at.controls);
        pages.push({ id, focus: at.focus, controls: at.controls, reached });
        await page.keyboard.press('Escape');
        await page.locator(`.settings-row[data-page="${id}"]`).waitFor();
    }
    return pages;
}

async function measureSwitch(page) {
    await page.locator('.settings-row[data-page="share"]').focus();
    await page.keyboard.press('Enter');
    const toggle = page.locator('.share-section').getByRole('switch', { name: SWITCH });
    await reach('the network switch', () => toggle.waitFor());
    const was = await toggle.getAttribute('aria-checked');
    const handle = await toggle.elementHandle();
    await toggle.focus();
    const press = async () => {
        await page.keyboard.press('Enter');
        /* the PC's answer, and the page drawn again from it */
        await page
            .waitForFunction(
                ([label, before]) =>
                    [...document.querySelectorAll('[role="switch"]')].some(
                        s =>
                            (s.textContent ?? '').includes(label) &&
                            s.getAttribute('aria-checked') !== before,
                    ),
                [SWITCH, was],
                { timeout: STEP_MS },
            )
            .catch(() => null);
        await page.waitForTimeout(600);
    };
    await press();
    const sw = await page.evaluate(label => {
        const s = [...document.querySelectorAll('[role="switch"]')].find(x =>
            (x.textContent ?? '').includes(label),
        );
        return {
            changed: s !== undefined,
            now: s?.getAttribute('aria-checked') ?? null,
            kept: s === document.activeElement,
        };
    }, SWITCH);
    const found = handle !== null;
    const changed = sw.changed && sw.now !== was;
    /* put it back, as it was found */
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    return { found, changed, kept: sw.kept };
}

async function measure(browser, { port, game }, size, mode) {
    const ctx = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        deviceScaleFactor: 1,
    });
    try {
        ctx.setDefaultTimeout(STEP_MS);
        await seedSpoilers(ctx, spoilerPrefs([game], 'all'));
        const page = await ctx.newPage();
        await page.goto(`http://localhost:${port}/${mode.search}`);
        await reach('the app', () => page.waitForSelector('[data-panel-tab="settings"]'));
        if (mode.search === '') {
            /* by the keyboard: the cog in focus and Enter */
            await page.locator('[data-panel-tab="settings"]').first().focus();
            await page.keyboard.press('Enter');
        }
        await reach('the list of pages', () => page.waitForSelector('.settings-row[data-page]'));
        await page.waitForTimeout(700);
        const first = (await page.evaluate(readControls)).first;
        const pages = await measurePages(page);
        const sw = await measureSwitch(page);
        return { first, pages, sw };
    } finally {
        await closeRouted(ctx);
    }
}

/** STEAMENTRY-18 to 20: Settings by keys alone, at both sizes, in both ways in, in each engine. */
export async function checkSteamSettings(engines, { game, port, expect }) {
    for (const [engine, browser] of Object.entries(engines)) {
        for (const size of SIZES) {
            for (const mode of MODES) {
                const label = `${game}, Settings by keys at ${size.name}, ${mode.name}, ${engine}`;
                try {
                    const m = await measure(browser, { port, game }, size, mode);
                    const problems = steamSettingsProblems(label, m);
                    expect(label, problems.length === 0, problems.join('; '));
                } catch (err) {
                    expect(label, false, err.message);
                }
            }
        }
    }
}
