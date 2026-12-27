/*
 * Acceptance criteria only a rendered page can show (docs/specs/): scrolling, what each page
 * holds, strike-through, sizes, fonts, colours. Each check names its criterion. Runs at phone
 * size on the offline demo (ui-check-demo.mjs); `expect(game, ok, message)` records a failure.
 */

import { checkReportSheet } from './ui-check-reports.mjs';
import { checkNetworkSwitch } from './ui-check-network.mjs';
import { checkNoAiNote } from './ui-check-chat.mjs';
import { luminance } from './css-colour.mjs';
import { detailSqueezed } from './ui-check-missions.mjs';
import {
    forEachSubtab,
    openFolds,
    openPanel,
    openSettingsHome,
    openSettingsPage,
    panelTabs,
} from './ui-check-nav.mjs';
import { checkBar } from './ui-check-bar.mjs';
import { checkGuides } from './ui-check-guides.mjs';
import { checkLayout } from './ui-check-layout.mjs';
import { checkQrButton } from './ui-check-qr.mjs';
import { checkMarks } from './ui-check-marks.mjs';
import { checkWhereLines } from './ui-check-facts.mjs';
import { checkCounterRow } from './ui-check-counters.mjs';
import { checkRebuildStrip } from './ui-check-strip.mjs';

import { stripMissed } from './ui-check-strip.mjs';
import { padMissed } from './ui-check-pad.mjs';

/** What the specs' offline checks never reached: the rebuild strip and the drawn pad. */
export const specsMissed = only => [...stripMissed(only), ...padMissed(only)];

/* everything tappable answers a touch this big in both directions (THEME-05) */
const TOUCH_PX = 44;

/** Opens every closed section on the page shown, so its whole content is measured. */
async function openAllSections(page) {
    await openFolds(page);
    await page.waitForTimeout(200);
}

/*
 * Measured in the browser, one aspect each (each runs on its own in the page, so it holds its own
 * helpers). `shown` is the page's visible elements below its main area.
 */
function shownElements() {
    const main = document.querySelector('.fm-main, main') ?? document.body;
    return [...main.querySelectorAll('*')].filter(
        el => el.getClientRects().length > 0 && window.getComputedStyle(el).visibility !== 'hidden',
    );
}

/** Struck-through text, and whether it's something finished (ITEMS-04). */
function measureStruck(shown) {
    return shown
        .filter(el => window.getComputedStyle(el).textDecorationLine.includes('line-through'))
        .filter(el => el.textContent.trim())
        .map(el => ({
            text: el.textContent.trim().slice(0, 30),
            done: Boolean(el.closest('.is-done, .goal-done, .guide-need.is-done')),
            chapter: el.matches('.guide-chapter .ref-acc-title'),
        }));
}

/**
 * Each control's touch area, probed rather than measured: 21 px out from its middle on each side
 * must still land on it (an invisible touch area counts; something on top of it doesn't). A
 * control whose own middle can't be reached is clipped (a plugin closing), so it's left out (THEME-05).
 */
function measureTouch() {
    const reach = 21;
    const on = (el, x, y) => {
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit) && (hit === el || el.contains(hit));
    };
    const out = [];
    for (const el of document.querySelectorAll(
        'button, [role="tab"], a[href], [role="button"], summary',
    )) {
        /* map pins keep their drawn size: close ones group into a "zoom in" cluster instead */
        if (!el.getClientRects().length || el.closest('.map-landmark, .map-cluster')) continue;
        /* at once: a manual's bar glides, and a probe mid-glide lands on another entry */
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        /* A stretched link (an absolute ::after over its row, SETTINGS-53's credits) is touched
         * over the row: probe around the row's centre, not the text's. */
        const after = window.getComputedStyle(el, '::after');
        const stretched =
            after.position === 'absolute' &&
            after.content !== 'none' &&
            window.getComputedStyle(el).position === 'static' &&
            el.offsetParent;
        const r = (stretched || el).getBoundingClientRect();
        const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
        if (!on(el, cx, cy)) continue;
        const probes = [
            [cx - reach, cy],
            [cx + reach, cy],
            [cx, cy - reach],
            [cx, cy + reach],
        ];
        const by = probes
            .filter(([x, y]) => !on(el, x, y))
            .map(([x, y]) => String(document.elementFromPoint(x, y)?.className ?? 'nothing'));
        const name = (el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 30);
        out.push({
            missed: by.length,
            by: [...new Set(by)].join(' '),
            name,
            w: r.width,
            h: r.height,
        });
    }
    return out;
}

/** Text set in monospace (THEME-06). */
function measureMono(shown) {
    return shown
        .filter(el => /mono/i.test(window.getComputedStyle(el).fontFamily))
        .filter(el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
        .map(el => el.textContent.trim().slice(0, 40));
}

/** Why a picked button is not marked as THEME-04 wants, or null. The open Settings cog is the one
 * exception: it keeps Settings' own red whatever the game (SETTINGS-171), so it is held to that. */
export function pickedMissed(s) {
    if (s.cog) {
        return s.ownRed && !s.green
            ? null
            : `"${s.name}" is the open Settings cog and is not in Settings' own red`;
    }
    return s.accent && !s.green
        ? null
        : `"${s.name}" is picked without the selection colours${s.green ? ' (green)' : ''}`;
}

/** What's picked or current, and whether it's in the selection colours or the green (THEME-04). */
function measurePicked(shown) {
    const rgb = v => {
        const probe = document.createElement('i');
        probe.style.color = v;
        document.body.append(probe);
        const out = window.getComputedStyle(probe).color;
        probe.remove();
        return out;
    };
    const root = window.getComputedStyle(document.documentElement);
    const [accent, active, green] = ['--accent', '--active-bg', '--secondary'].map(v =>
        rgb(root.getPropertyValue(v).trim()),
    );
    const picked =
        '[aria-current="page"], [aria-selected="true"], [aria-pressed="true"], .active, .is-selected';
    /* on a manual's paper a picked one takes the paper's colours, not the accent (REFMAN-38): it
     * must still stand out from the ones beside it that aren't picked */
    const fill = el => window.getComputedStyle(el).backgroundColor;
    const standsOut = el => {
        const others = [...el.parentElement.children].filter(
            o => o.tagName === el.tagName && !o.matches(picked),
        );
        return others.length > 0 && others.every(o => fill(o) !== fill(el));
    };
    return (
        shown
            /* the last breadcrumb says where you are (aria-current), it is not a choice made (SETTINGS-157) */
            .filter(el => el.matches(picked) && !el.closest('.settings-crumbs'))
            .map(el => {
                const s = window.getComputedStyle(el);
                const paints = [s.color, s.backgroundColor, s.borderTopColor, s.outlineColor];
                /* a manual's bar underlines the page shown (REFMAN-20) */
                if (parseFloat(s.borderBottomWidth) > 0) paints.push(s.borderBottomColor);
                /* the open Settings cog keeps Settings' own red whatever the game (SETTINGS-171): it
                 * is held to that red (--brand-red, panels/settings-shell.css), not to the accent */
                const cog = el.matches('.fm-topbar-cog');
                return {
                    name: (el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 30),
                    cog,
                    ownRed: paints.includes('rgb(200, 62, 43)'),
                    accent:
                        (el.closest('.ref-page') !== null && standsOut(el)) ||
                        paints.includes(accent) ||
                        paints.includes(active) ||
                        s.boxShadow.includes(accent),
                    green: paints.includes(green),
                };
            })
    );
}

/** The "not tracked" labels left in words, and each unknown mark's size, ink and dimming, against
 * what it sits in (MISSIONS-06, ITEMS-30). */
function measureUntracked(shown) {
    /* a label, alone or a count's part ("· 1 not tracked"), not prose that says the words */
    const label = /^(?:· )?(?:\d+ )?not tracked$/i;
    /* a probe in `parent`'s place, coloured by `value`, says what that colour computes to there
     * (inside: page.evaluate runs only this function's own code) */
    const colourIn = (parent, value) => {
        const probe = document.createElement('span');
        probe.style.color = value;
        parent.append(probe);
        const colour = window.getComputedStyle(probe).color;
        probe.remove();
        return colour;
    };
    return {
        words: shown
            .filter(el =>
                [...el.childNodes].some(n => n.nodeType === 3 && label.test(n.textContent.trim())),
            )
            .map(el => el.textContent.trim().slice(0, 40)),
        marks: shown
            .filter(el => el.classList.contains('unknown-mark'))
            .map(el => {
                const box = el.getBoundingClientRect();
                const s = window.getComputedStyle(el);
                const parent = el.parentElement;
                const ps = window.getComputedStyle(parent);
                /* a row's mark takes the tick's 22 px column; a counter's stands for a reading */
                const limit = el.classList.contains('is-mark')
                    ? 22
                    : el.classList.contains('counter-val')
                      ? 24
                      : parseFloat(ps.fontSize) * 1.6;
                /* the quiet ink, the page's ink on the gold, or the count's own ink inside a count */
                const inks = [
                    colourIn(parent, 'var(--muted)'),
                    colourIn(parent, 'var(--page-ink)'),
                ];
                if (parent.matches('.kicker-count, .collect-sub, .is-untracked'))
                    inks.push(ps.color);
                return {
                    name: el.getAttribute('aria-label'),
                    size: Math.max(box.width, box.height),
                    limit,
                    quietInk: inks.includes(s.color),
                    colour: s.color,
                    dimmed: Number(s.opacity) < 1 || s.filter !== 'none',
                };
            }),
    };
}

/** Where health and magic and the place name show (ITEMS-01, ITEMS-02, MAP-01, SHELL-07). */
function measureWhere() {
    return {
        vitals: document.querySelectorAll('.vitals-strip').length,
        place: [...document.querySelectorAll('.map-place-caption')].filter(
            el => el.getClientRects().length > 0,
        ).length,
        placeInBar: document.querySelectorAll('.fm-topbar .map-place-caption').length,
        /* a control the place name runs under: none (MAP-01) */
        placeUnder: (() => {
            const cap = document.querySelector('.map-place-caption')?.getBoundingClientRect();
            if (!cap) return [];
            return [...document.querySelectorAll('button')]
                .filter(b => {
                    const r = b.getBoundingClientRect();
                    return (
                        r.width > 0 &&
                        r.left < cap.right - 1 &&
                        r.right > cap.left + 1 &&
                        r.top < cap.bottom - 1 &&
                        r.bottom > cap.top + 1
                    );
                })
                .map(b => (b.getAttribute('aria-label') ?? b.textContent).trim());
        })(),
        /* MISSIONS-11: on a page theme, a section's title sits on its gold card */
        bareKickers:
            document.documentElement.dataset.frame !== 'page'
                ? []
                : [...document.querySelectorAll('.standalone-panel .sec-kicker:not(.page-kicker)')]
                      .filter(el => el.getClientRects().length > 0)
                      .filter(el => {
                          for (let a = el.parentElement; a; a = a.parentElement)
                              if (window.getComputedStyle(a).backgroundImage.includes('gradient'))
                                  return false;
                          return true;
                      })
                      .map(el => el.textContent.trim()),
        walkthrough: document.querySelectorAll('.guide-next').length,
        objectives: document.querySelectorAll('.goal-item').length,
    };
}

/** Everything the page checks need, measured with its sections open. */
async function measurePage(page) {
    const shown = await page.evaluateHandle(shownElements);
    const m = {
        struck: await page.evaluate(measureStruck, shown),
        mono: await page.evaluate(measureMono, shown),
        picked: await page.evaluate(measurePicked, shown),
        untracked: await page.evaluate(measureUntracked, shown),
        ...(await page.evaluate(measureWhere)),
    };
    await shown.dispose();
    return { ...m, tappable: await page.evaluate(measureTouch) };
}

/** The page scrolls inside itself, never the document (SHELL-10). */
async function documentScrolls(page) {
    const box = page.viewportSize();
    await page.mouse.move(box.width / 2, box.height / 2);
    await page.mouse.wheel(0, 4000);
    await page.waitForTimeout(250);
    return page.evaluate(() => {
        const d = document.scrollingElement;
        return d.scrollTop > 0 || d.scrollHeight > window.innerHeight + 1;
    });
}

/* versions (0.5.9, v24.5.0), paths and addresses: what monospace is for (THEME-06). A path from
 * the home folder or the root may hold spaces and quotes (~/ROMs/ps3/Demon's Souls). */
export const MONO_OK =
    /^(v?\d+(\.\d+)+\S*|~?\/\S.*|[~./\w-]*\/[\w./~-]*|[\w.-]+:\d+|https?:\S+|\S+\.local\S*)$/;

/** What sits where: health and magic, the place name, the lists beside a walkthrough. */
function checkPlacement(m, { game, label, at, expect }) {
    /* ITEMS-01 */
    expect(
        game,
        m.vitals > 0 === (label === 'Inventory') || m.vitals === 0,
        `${at} health and magic shown`,
    );
    /* ITEMS-02, MAP-01, SHELL-07 */
    expect(game, label === 'Map' || m.place === 0, `${at} the place name is shown off the map`);
    expect(game, m.placeInBar === 0, `${at} the bar shows the place name`);
    for (const name of m.placeUnder)
        expect(game, false, `${at} the place name runs under "${name}"`);
    /* MISSIONS-11 */
    if (label === 'Missions')
        for (const k of m.bareKickers)
            expect(game, false, `${at} section "${k}" isn't on a page card`);
    /* MISSIONS-08 */
    expect(
        game,
        m.walkthrough === 0 || m.objectives === 0,
        `${at} ${m.objectives} objective rows beside the walkthrough`,
    );
}

/** How things are drawn: strike-through, touch areas, fonts, selection colours. */
function checkDrawing(m, { game, label, at, expect }) {
    /* ITEMS-04; MISSIONS-14: a finished chapter has its tick and its name as written */
    for (const s of m.struck)
        expect(
            game,
            label === 'Missions' && s.done && !s.chapter,
            `${at} "${s.text}" is struck through`,
        );
    /* THEME-05 */
    for (const t of m.tappable)
        expect(
            game,
            t.missed === 0,
            `${at} "${t.name}" (${Math.round(t.w)}x${Math.round(t.h)}) has a touch area under ${TOUCH_PX}px (${t.by})`,
        );
    /* THEME-06 */
    for (const text of m.mono) expect(game, MONO_OK.test(text), `${at} "${text}" is in monospace`);
    /* THEME-04, MAP-03: what's picked is marked in the accent, never in the theme's green */
    for (const s of m.picked) {
        const missed = pickedMissed(s);
        expect(game, missed === null, `${at} ${missed}`);
    }
    /* ITEMS-30: not tracked is the unknown mark, never the words, and the mark says its name */
    for (const text of m.untracked.words)
        expect(game, false, `${at} "${text}" says not tracked in words, not with the unknown mark`);
    for (const u of m.untracked.marks)
        expect(game, u.name === 'Not tracked', `${at} an unknown mark is named "${u.name}"`);
    /* MISSIONS-06: the mark stays quiet: no bigger than its line (a row's in the tick's 22 px
     * column, a counter's as its reading), in the quiet ink; ITEMS-30: never dimmed as missing */
    for (const u of m.untracked.marks) {
        expect(
            game,
            u.size <= u.limit + 0.5,
            `${at} an unknown mark is loud (${u.size.toFixed(1)}px, over ${u.limit.toFixed(1)}px)`,
        );
        expect(
            game,
            u.quietInk,
            `${at} an unknown mark is drawn in ${u.colour}, not the quiet ink`,
        );
        expect(game, !u.dimmed, `${at} an unknown mark is dimmed, as missing is drawn`);
    }
}

/** One page, its sections open: `where` names it in a failure (a sub-tab's name added). */
async function checkPage(page, { game, label, expect, where = label }) {
    await openAllSections(page);
    const m = await measurePage(page);
    const at = `${where}:`;
    checkPlacement(m, { game, label, at, expect });
    checkDrawing(m, { game, label, at, expect });
    /* SHELL-10 */
    expect(game, !(await documentScrolls(page)), `${at} the document scrolls, not the page`);
    if (label === 'Missions') {
        const squeezed = await detailSqueezed(page);
        if (squeezed) expect(game, false, `${at} ${squeezed}`);
    }
    await checkMarks(page, { game, at, expect });
    await checkCounterRow(page, { game, at, expect });
    /* SHELL-53 */
    await checkRebuildStrip(page, { game, at, expect });
}

/* A page with sub-tabs (Missions' Main and Side Quests, a manual's pages) is checked on each (forEachSubtab). */
function checkEachSubtab(page, game, label, expect) {
    return forEachSubtab(page, name =>
        checkPage(page, { game, label, expect, where: name ? `${label} (${name})` : undefined }),
    );
}

/** Every page in turn, and the bar's own promises. */
export async function checkSpecs(page, game, expect) {
    for (const label of await panelTabs(page)) {
        await openPanel(page, label);
        await page.waitForTimeout(250);
        await checkEachSubtab(page, game, label, expect);
        if (label === 'Chat') await checkNoAiNote(page, game, expect);
    }
    await openSettingsHome(page);
    await checkPage(page, { game, label: 'Settings', expect });
    await checkSettingsLevels(page, game, expect);
    await checkQrButton(page, game, expect);
    await checkReportSheet(page, game, expect);
    await checkNetworkSwitch(page, game, expect);
    await checkDark(page, game, expect);
    await checkBar(page, game, expect);
    await checkGuides(page, game, expect);
    await checkLayout(page, game, expect, await panelTabs(page));
    await checkWhereLines(page, game, expect);
}

/** THEME-01: dark whatever the game, and a game without a theme gets the default page. */
async function checkDark(page, game, expect) {
    const s = await page.evaluate(() => ({
        bg: window.getComputedStyle(document.body).backgroundColor,
        frame: document.documentElement.dataset.frame ?? '',
        accent: window
            .getComputedStyle(document.documentElement)
            .getPropertyValue('--accent')
            .trim(),
        danger: window
            .getComputedStyle(document.documentElement)
            .getPropertyValue('--danger')
            .trim(),
    }));
    /* the default theme's accent is its gold, not the danger red it once fell back to */
    expect(game, s.accent !== s.danger, `the accent is the danger colour (${s.accent})`);
    expect(game, luminance(s.bg) < 0.05, `the app's background isn't dark (${s.bg})`);
    expect(game, s.frame === 'page', `the page frame is "${s.frame}", not the default page`);
}

/** SETTINGS-157: Settings opens at a list of pages; a page (Plugins) shows alone, its items on dark cards. */
async function checkSettingsLevels(page, game, expect) {
    expect(
        game,
        (await page.locator('.settings-row').count()) >= 9,
        'Settings does not open at its list of pages',
    );
    await openSettingsPage(page, 'plugins');
    /* the playing game's plugin opens by itself (SETTINGS-323): the list is one crumb back */
    const back = page.locator('.settings-crumbs a', { hasText: 'Plugins' });
    if ((await page.locator('.plugin-page').count()) > 0 && (await back.count()) > 0)
        await back.first().click();
    await page.locator('a.plugin-row').first().waitFor({ timeout: 5000 });
    const s = await page.evaluate(() => ({
        nested: document.querySelectorAll('.settings-card .settings-card').length,
        crumbs: [...document.querySelectorAll('.settings-crumbs li')].map(li => li.textContent),
        items: [...document.querySelectorAll('.settings-card .settings-list')].map(
            el => window.getComputedStyle(el).backgroundColor,
        ),
    }));
    expect(game, s.nested === 0, 'a Settings page holds another page');
    expect(game, s.crumbs.join('/') === 'Settings/Plugins', `breadcrumbs read ${s.crumbs}`);
    for (const bg of s.items)
        expect(
            game,
            !bg.startsWith('rgba(0, 0, 0, 0)') && luminance(bg) < 0.1,
            `a Settings item isn't on a dark card (${bg})`,
        );
    /* tapping a plugin opens its page in place: no dialog, no new window */
    const plugin = page.locator('a.plugin-row').first();
    if (await plugin.count()) {
        await plugin.click();
        expect(
            game,
            (await page.locator('[role="dialog"]').count()) === 0,
            'a plugin opens a pop-up',
        );
    }
}
