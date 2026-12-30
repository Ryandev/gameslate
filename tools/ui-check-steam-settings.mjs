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

import { installMutedAudio } from './ui-check-muted-audio.mjs';
import { closeRouted } from './close-routed.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { SETTINGS_PAGE_IDS } from './ui-check-nav.mjs';

const SIZES = [
    { name: '1280x800', width: 1280, height: 800 },
    { name: '1920x1080', width: 1920, height: 1080 },
];
const MODES = [
    { name: 'an ordinary browser', search: '', hash: '' },
    /* as the entry opens it (STEAMENTRY-02): at Settings, whatever the app was last showing */
    { name: 'the Steam entry', search: '?steam', hash: '#settings' },
];
const STEP_MS = 10_000;
/* longer than the 300 ms the page ignores a press after it places the focus (STEAMENTRY-28) */
const QUIET_MS = 450;
const MOST_PAGES = 5;
const SWITCH = 'Let other devices on this network connect';
const MAX_KEYS = 150;

/* a game's own Permissions page, a page inside a page (STEAMENTRY-18, 20) */
function innerProblems(label, inner) {
    if (!inner.found)
        return [
            `${label}: the check never met its subject: no game's own Permissions page was reached`,
        ];
    const problems = [];
    if (inner.focus !== 'control')
        problems.push(
            `${label}: a game's own Permissions page: ${inner.focus === 'none' ? 'nothing is in focus' : "the focus is not on the page's first control"}`,
        );
    if (!inner.pressed)
        problems.push(
            `${label}: the check never met its subject: the Permissions switch did not change when pressed`,
        );
    else if (!inner.kept)
        problems.push(`${label}: the focus left the Permissions switch after the PC answered`);
    if (!inner.left)
        problems.push(
            `${label}: a game's own Permissions page: Escape did not go back to the list`,
        );
    return problems;
}

/* what is wrong with one page of the list, opened by Enter */
function pageProblems(label, p) {
    const problems = [];
    if (!p.opened) {
        problems.push(`${label}: ${p.id}: the page did not open by Enter`);
        return problems;
    }
    if (!p.left) problems.push(`${label}: ${p.id}: Escape did not go back to the list of pages`);
    if (p.focus === 'none')
        problems.push(`${label}: ${p.id}: nothing is in focus once it has loaded`);
    else if (p.focus === 'other')
        problems.push(`${label}: ${p.id}: the focus is not on the page's first control`);
    if (p.reached < p.controls)
        problems.push(
            `${label}: ${p.id}: the arrows reach ${p.reached} of its ${p.controls} controls${p.missing?.length ? ` (not: ${p.missing.join(' | ')})` : ''}`,
        );
    return problems;
}

/** What the page measured of each Settings page opened by Enter and of the first focus, and of the
 * switch pressed: `first`, `inner` (a game's own Permissions page, a page inside a page: { found, focus }), `pages` ({ id, focus: 'control' | 'way-back' | 'none' | 'other',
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
    problems.push(...innerProblems(label, m.inner));
    for (const p of m.pages) problems.push(...pageProblems(label, p));
    if (!m.sw.found || !m.sw.changed)
        problems.push(
            `${label}: the check never met its subject: the switch ${m.sw.found ? 'did not change' : 'was not found'}`,
        );
    else if (!m.sw.kept) problems.push(`${label}: the focus left the switch after the PC answered`);
    return problems;
}

/** Run in the page: Settings' own controls, as the arrows see them (visible, in page order). */
export function readControls() {
    const FOCUSABLE =
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
    const shut = el => el.closest('[hidden], [inert], [aria-hidden="true"]') !== null;
    /* what to call a control in a failure line, so any miss can be found: its words, else the label
     * around it or its aria-label, else what it is (INPUT type=password "API key") */
    function nameOf(el) {
        const words = (el.getAttribute('aria-label') || el.textContent || '')
            .replace(/\s+/g, ' ')
            .trim();
        if (words !== '') return words.slice(0, 40);
        const label = el.closest('label')?.querySelector('span')?.textContent?.trim() ?? '';
        const bits = ['type', 'name', 'id', 'placeholder']
            .map(a => (el.getAttribute(a) ? `${a}=${el.getAttribute(a)}` : ''))
            .filter(Boolean);
        return `${el.tagName}${bits.length ? ` ${bits.join(' ')}` : ''}${label ? ` "${label}"` : ''}`.slice(
            0,
            80,
        );
    }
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
        names: mine.map(nameOf),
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

/* every control of the page the arrows reach, from where the focus is: Down to the end, then Up, and at
 * each stop one step Right and one Left (a control beside another is reached sideways, STEAMENTRY-16).
 * Returns how many were reached and the names of those not. */
/* one step Right and one Left from where the focus is, noting what they reach; then the focus is put back
 * where it was BY SCRIPT. The opposite key is not a way back: Right from a row with a button far right on
 * another line, then Left, need not return, and the walk would go on from a place it never chose (the
 * Thinkpad's n1088c run lost its way this way on Plugins, Supported games and the AI page). */
async function probeSideways(page, note, read) {
    /* a choice among radios takes Right and Left as its own (it changes the choice, and with it the fields
     * the page shows: ChoiceRows), so a probe there would change the page it is counting */
    if (await page.evaluate(() => document.activeElement?.type === 'radio')) return;
    const here = await page.evaluateHandle(() => document.activeElement);
    for (const side of ['ArrowRight', 'ArrowLeft']) {
        await page.keyboard.press(side);
        note(await read());
        await here.evaluate(el => el.focus({ preventScroll: true }));
    }
    await here.dispose();
}

async function arrowsReach(page, names) {
    const seen = new Set();
    await page.evaluate(() => {
        const body = document.querySelector('.settings-card-body');
        window.__walkStart = [
            ...(body?.querySelectorAll(
                'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
            ) ?? []),
        ].filter(
            el =>
                el.closest('[hidden], [inert], [aria-hidden="true"]') === null &&
                el.getClientRects().length > 0,
        );
    });
    const read = () => page.evaluate(readControls);
    const note = at => {
        if (at.index >= 0) seen.add(at.index);
        return at.index;
    };
    note(await read());
    for (const key of ['ArrowDown', 'ArrowUp']) {
        for (let i = 0; i < MAX_KEYS; i++) {
            const before = (await read()).index;
            await page.keyboard.press(key);
            const here = note(await read());
            if (here === before) break;
            await probeSideways(page, note, read);
        }
    }
    /* Down and Up through a choice among radios choose as they go (a keyboard's arrows, as native radio
     * buttons do, and a controller mapped to them): the fields of the provider first chosen are then gone
     * from the page, and are not unreached controls of it. A control still on the page, unreached, is. */
    const gone = await page.evaluate(() =>
        (window.__walkStart ?? []).map(
            el =>
                !el.isConnected ||
                el.getClientRects().length === 0 ||
                el.closest('[hidden], [inert], [aria-hidden="true"]') !== null,
        ),
    );
    const unseen = names.map((name, i) => ({ name, i })).filter(c => !seen.has(c.i));
    return {
        reached: seen.size,
        missing: unseen.filter(c => !gone[c.i]).map(c => c.name),
        gone: unseen.filter(c => gone[c.i]).map(c => c.name),
    };
}

const LIST = '.settings-row[data-page]';
const LEAVE_MS = 3000;

/* Escape once, as a pad's B comes: the list of pages is back within LEAVE_MS, or not. Where it is not,
 * the run is put back at the list by its address (it goes on to the next page) and says so. */
async function leave(page) {
    await page.keyboard.press('Escape');
    const left = await page
        .locator(LIST)
        .first()
        .waitFor({ timeout: LEAVE_MS })
        .then(() => true)
        .catch(() => false);
    if (left) return { left, lost: false };
    await page.evaluate(() => {
        window.location.hash = '#settings';
    });
    const back = await page
        .locator(LIST)
        .first()
        .waitFor({ timeout: LEAVE_MS })
        .then(() => true)
        .catch(() => false);
    return { left, lost: !back };
}

async function measurePages(page) {
    const pages = [];
    const ids = await page.$$eval(LIST, rows => rows.map(r => r.getAttribute('data-page')));
    for (const id of ids.filter(i => SETTINGS_PAGE_IDS.includes(i))) {
        await page.locator(`.settings-row[data-page="${id}"]`).focus();
        await page.keyboard.press('Enter');
        const opened = await page
            .locator('.settings-card')
            .waitFor({ timeout: LEAVE_MS })
            .then(() => true)
            .catch(() => false);
        if (!opened) {
            pages.push({ id, opened, left: true, focus: 'none', controls: 0, reached: 0 });
            continue;
        }
        await page.waitForTimeout(700);
        const at = await page.evaluate(readControls);
        const { reached, missing, gone } = await arrowsReach(page, at.names);
        const out = await leave(page);
        pages.push({
            id,
            opened,
            left: out.left,
            focus: at.focus,
            /* the controls the walk itself took off the page are not asked of it */
            controls: at.controls - gone.length,
            reached,
            missing,
            gone,
        });
        if (out.lost) break;
    }
    return pages;
}

/* the switch of a game's own Permissions page, pressed by Enter: the PC answers, the page draws again, and
 * the focus is on a switch of the same words. It is put back as it was found. */
async function pressPermissionSwitch(page) {
    const sw = page.locator('.settings-card-body [role="switch"]').first();
    /* the page puts this switch in focus when its list has come: a press inside the quiet time after that is held */
    await sw.waitFor({ timeout: STEP_MS }).catch(() => null);
    await page.waitForTimeout(QUIET_MS);
    if ((await sw.count()) === 0) return { pressed: false, kept: false };
    const name = ((await sw.textContent()) ?? '').trim();
    const was = await sw.getAttribute('aria-checked');
    const same = () =>
        page.evaluate(
            ([label, before]) => {
                const at = document.activeElement;
                const now = [...document.querySelectorAll('[role="switch"]')].find(x =>
                    (x.textContent ?? '').includes(label),
                );
                return {
                    changed: now?.getAttribute('aria-checked') !== before,
                    kept: at !== null && at === now,
                };
            },
            [name.slice(0, 20), was],
        );
    await sw.focus();
    await page.keyboard.press('Enter');
    await page
        .waitForFunction(
            ([label, before]) =>
                [...document.querySelectorAll('[role="switch"]')].some(
                    x =>
                        (x.textContent ?? '').includes(label) &&
                        x.getAttribute('aria-checked') !== before,
                ),
            [name.slice(0, 20), was],
            { timeout: STEP_MS },
        )
        .catch(() => null);
    await page.waitForTimeout(800);
    const out = await same();
    if (out.changed) {
        /* put back as found */
        await page.keyboard.press('Enter');
        await page.waitForTimeout(1200);
    }
    return { pressed: out.changed, kept: out.kept };
}

/* a page inside a page, by keys: a game's own Permissions page takes the focus like any other
 * (STEAMENTRY-18), its switch keeps it (STEAMENTRY-20), and Escape goes back a level at a time */
async function measureInner(page) {
    await page.locator('.settings-row[data-page="permissions"]').focus();
    await page.keyboard.press('Enter');
    const game = page.locator('.settings-card-body a.settings-row').first();
    const found = await game
        .waitFor({ timeout: STEP_MS })
        .then(() => true)
        .catch(() => false);
    if (!found) return { found, focus: 'none', pressed: false, kept: false, left: true };
    await game.focus();
    /* the list has just put this row in focus: a press inside the quiet time after that is held */
    await page.waitForTimeout(QUIET_MS);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(900);
    const { focus } = await page.evaluate(readControls);
    const { pressed, kept } = await pressPermissionSwitch(page);
    /* one level back is the Permissions list, a second the list of pages */
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    const out = await leave(page);
    return { found, focus, pressed, kept, left: out.left };
}

async function measureSwitch(page) {
    await page.locator('.settings-row[data-page="share"]').focus();
    await page.keyboard.press('Enter');
    const toggle = page.locator('.share-page').getByRole('switch', { name: SWITCH });
    await reach('the network switch', () => toggle.waitFor());
    const was = await toggle.getAttribute('aria-checked');
    const handle = await toggle.elementHandle();
    await toggle.focus();
    /* the page placed focus on a row it drew just now: a press inside the quiet time after that is held */
    await page.waitForTimeout(QUIET_MS);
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
    /* the Steam entry's switches make a sound: none is made here (STEAMENTRY-22) */
    await ctx.addInitScript(installMutedAudio, '');
    try {
        ctx.setDefaultTimeout(STEP_MS);
        await seedSpoilers(ctx, spoilerPrefs([game], 'all'));
        const page = await ctx.newPage();
        await page.goto(`http://localhost:${port}/${mode.search}${mode.hash}`);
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
        const inner = await measureInner(page);
        const sw = await measureSwitch(page);
        return { first, pages, inner, sw };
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
