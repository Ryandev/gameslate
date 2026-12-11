/*
 * Acceptance criteria only a rendered page can show (docs/specs/): scrolling, what each page
 * holds, strike-through, sizes, fonts, colours. Each check names its criterion. Runs at phone
 * size on the offline demo (ui-check-demo.mjs); `expect(game, ok, message)` records a failure.
 */

import { detailSqueezed } from './ui-check-missions.mjs';
import { forEachSubtab, openPanel, panelTabs, PANEL_LABEL } from './ui-check-nav.mjs';
import { checkTitleStrips } from './ui-check-titles.mjs';

/* everything tappable answers a touch this big in both directions (THEME-05) */
const TOUCH_PX = 44;

/** Opens every closed section on the page shown, so its whole content is measured. */
async function openAllSections(page) {
    const closed = page.locator('.ref-acc-head[aria-expanded="false"]:visible');
    for (let guard = 0; guard < 60 && (await closed.count()) > 0; guard++)
        await closed.first().click();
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
        el.scrollIntoView({ block: 'center', inline: 'center' });
        const r = el.getBoundingClientRect();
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
    return shown
        .filter(el => el.matches(picked))
        .map(el => {
            const s = window.getComputedStyle(el);
            const paints = [s.color, s.backgroundColor, s.borderTopColor, s.outlineColor];
            return {
                name: (el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 30),
                accent:
                    paints.includes(accent) ||
                    paints.includes(active) ||
                    s.boxShadow.includes(accent),
                green: paints.includes(green),
            };
        });
}

/** How a "Not tracked" label is set, against body text (MISSIONS-06). */
function measureUntracked(shown) {
    const body = parseFloat(window.getComputedStyle(document.body).fontSize);
    return (
        shown
            /* alone, or a count's unread part ("· 1 not tracked") */
            .filter(
                el =>
                    /^(?:· \d+ )?not tracked$/i.test(el.textContent.trim()) &&
                    el.children.length === 0,
            )
            .map(el => {
                const s = window.getComputedStyle(el);
                return {
                    size: parseFloat(s.fontSize),
                    weight: Number(s.fontWeight),
                    upper: s.textTransform === 'uppercase',
                    body,
                };
            })
    );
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

/* versions (0.5.9, v24.5.0), paths and addresses: what monospace is for (THEME-06) */
const MONO_OK = /^(v?\d+(\.\d+)+\S*|[~./\w-]*\/[\w./~-]*|[\w.-]+:\d+|https?:\S+|\S+\.local\S*)$/;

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
    for (const s of m.picked)
        expect(
            game,
            s.accent && !s.green,
            `${at} "${s.name}" is picked without the selection colours${s.green ? ' (green)' : ''}`,
        );
    /* MISSIONS-06: "not tracked" stays quiet: no larger than body text, not bold, not capitals */
    for (const u of m.untracked)
        expect(
            game,
            u.size <= u.body && u.weight < 600 && !u.upper,
            `${at} "Not tracked" is loud (${u.size}px, weight ${u.weight}${u.upper ? ', capitals' : ''})`,
        );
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
    /* THEME-07: the done tick is text on its green plate, so it needs text contrast */
    for (const { fg, bg } of await page.$$eval('.guide-mark.is-done', marks =>
        marks.map(m => {
            const s = window.getComputedStyle(m);
            return { fg: s.color, bg: s.backgroundColor };
        }),
    ))
        expect(
            game,
            contrast(fg, bg) >= 4.5,
            `${at} a done tick is ${contrast(fg, bg).toFixed(1)}:1 on its plate, under 4.5`,
        );
}

/* A page with sub-tabs (Missions' Main and Side Quests) is checked on each (forEachSubtab). */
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
    }
    await page.locator('[data-panel-tab="settings"]').first().click();
    await checkPage(page, { game, label: 'Settings', expect });
    await checkSettingsLevels(page, game, expect);
    await checkDark(page, game, expect);
    await checkBar(page, game, expect);
    await checkWhereLines(page, game, expect);
}

/*
 * ITEMS-05, QUEST-05: a tapped slot's details lead with where to get it, bold, in the body
 * colour. Every slot on Items and Ref is tapped until one has a where line; a game whose
 * entries all have one (WHERE_GAMES) must show it.
 */
const WHERE_GAMES = new Set(['ship-of-harkinian']);

async function checkWhereLines(page, game, expect) {
    /* the pages this game has: Doom has no Ref */
    const shown = new Set(await panelTabs(page));
    for (const label of [PANEL_LABEL.inventory, PANEL_LABEL.reference].filter(l => shown.has(l))) {
        await openPanel(page, label);
        await openAllSections(page);
        const slots = page.locator('.mm-mask-slot:visible');
        let line = null;
        for (let i = 0, n = await slots.count(); i < n && !line; i++) {
            await slots.nth(i).click();
            line = await page.evaluate(() => {
                const el = document.querySelector('.entry-where');
                if (!el || !el.getClientRects().length) return null;
                const s = window.getComputedStyle(el);
                const probe = document.createElement('i');
                probe.style.color = 'var(--ink)';
                el.parentElement.append(probe);
                const ink = window.getComputedStyle(probe).color;
                probe.remove();
                return { weight: Number(s.fontWeight), color: s.color, ink };
            });
        }
        if (!line) {
            expect(game, !WHERE_GAMES.has(game), `${label}: no tapped slot shows where to get it`);
            continue;
        }
        expect(game, line.weight >= 600, `${label}: the where line isn't bold (${line.weight})`);
        expect(
            game,
            line.color === line.ink,
            `${label}: the where line isn't in the body colour (${line.color}, body ${line.ink})`,
        );
    }
}

/** The bar at the phone width the demo runs at (360 px). */
async function checkBar(page, game, expect) {
    await openPanel(page, PANEL_LABEL.inventory);
    const bar = await page.evaluate(() => {
        const tabs = [...document.querySelectorAll('.fm-tab')];
        const icons = tabs.map(t => t.querySelector('img, svg')).filter(Boolean);
        const logo = document.querySelector('.fm-topbar-logo');
        return {
            /* the logo's place, not its picture: the demo has no game art */
            logo: logo.getClientRects().length > 0 && logo.getBoundingClientRect().width > 0,
            names: tabs.map(t => t.textContent.trim()).filter(Boolean),
            iconPx: icons.map(i => Math.round(i.getBoundingClientRect().width)),
            dimmed: icons.filter(i => {
                const s = window.getComputedStyle(i);
                return Number(s.opacity) < 1 || s.filter !== 'none';
            }).length,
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

/* the luminance of an rgb() colour, 0 (black) to 1 (white) */
function luminance(css) {
    const [r, g, b] = (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lin = c => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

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

/** SETTINGS-02: two levels: sections titled on the gold, items on dark cards, no sub-pages. */
async function checkSettingsLevels(page, game, expect) {
    const s = await page.evaluate(() => {
        const clear = c => c === 'rgba(0, 0, 0, 0)' || c === 'transparent';
        return {
            nested: document.querySelectorAll('.settings-card .settings-card').length,
            heads: [...document.querySelectorAll('.settings-card > .ref-acc-head')].map(h =>
                clear(window.getComputedStyle(h).backgroundColor),
            ),
            items: [...document.querySelectorAll('.settings-card .plugin-block')].map(
                el => window.getComputedStyle(el).backgroundColor,
            ),
        };
    });
    expect(game, s.nested === 0, 'a Settings section holds another section');
    expect(
        game,
        s.heads.length > 0 && s.heads.every(Boolean),
        'a section title sits on its own panel, not the gold',
    );
    for (const bg of s.items)
        expect(
            game,
            !bg.startsWith('rgba(0, 0, 0, 0)') && luminance(bg) < 0.1,
            `a Settings item isn't on a dark card (${bg})`,
        );
    /* tapping a plugin opens it in place: no dialog, no new page */
    const plugin = page.locator('.plugin-block:not([open]) > summary').first();
    if (await plugin.count()) {
        await plugin.click();
        expect(
            game,
            (await page.locator('[role="dialog"]').count()) === 0,
            'a plugin opens a pop-up',
        );
    }
}
