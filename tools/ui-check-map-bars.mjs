#!/usr/bin/env node
/*
 * Offline check of the Map's bars (docs/specs/map.md, MAP-130, MAP-131; MAP-300: no boss row;
 * ITEMS-55's wrapping strip), at a phone (390 px) and iPad landscape (1180 x 820), in the real
 * built CSS. The demo games have no boss and no level counters, so the page is made by hand: the
 * real MapTopBar, MapStatusBars and VitalsStrip drawn to markup with bosses in the fight, a level
 * counter pair and a long area name, put in the built stylesheet's .map-stage and .vitals-strip.
 * It asserts with getBoundingClientRect that no boss row is drawn (MAP-300), that the area name,
 * tools and level bar do not overlap, that the level bar is no wider than 420 px and the bars a
 * small share of the Map, and that nothing leaves the strip. No screenshot is taken, so no
 * baseline is touched.
 * Run `yarn build:web` first, then `node tools/ui-check-map-bars.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { drawn, liveScript } from './ui-check-map-bars-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');

const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');

const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 1180, height: 820 },
];
/* what a bar says may not be cut off, and a rounding of a sub-pixel is not an overlap */
const SLACK = 0.5;
/* a name far longer than any demo game has (a real game's, as Castlevania's): it must shorten, not cover */
/* the longest area name the demo games have (Doom's, tools/fixtures/doom-freedoom/manifest.json) */
const DEMO_LONGEST_NAME = 'E1M1: Outer Prison';
const LONG_NAME = 'Castle Keep: Underground Waterway of the Forgotten Kings, Lower Cistern';

/* runs in the page: every rectangle the assertions compare, by name */
function measure() {
    const box = el => {
        const r = el.getBoundingClientRect();
        return {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            w: r.width,
            h: r.height,
        };
    };
    const one = sel => {
        const el = document.querySelector(sel);
        return el ? box(el) : null;
    };
    const bossRows = document.querySelectorAll('.boss-bar, .boss-bars').length;
    return {
        stage: one('.map-stage'),
        caption: one('.map-place-caption'),
        tools: one('.panel-tools'),
        floors: one('.map-floors-and-place'),
        statusBars: one('.map-status-bars'),
        bossRows,
        level: one('.level-bar'),
        barH: one('.map-bar-top')?.h ?? null,
        select: one('.map-floors .fl-select'),
        options: [...document.querySelectorAll('.map-floors .fl-select option')].map(
            o => o.textContent,
        ),
        chosen:
            document.querySelector('.map-floors .fl-select')?.selectedOptions[0]?.textContent ??
            null,
        tabs: [...document.querySelectorAll('.seg-viewed [role=tab]')].map(el => ({
            ...box(el),
            selected: el.getAttribute('aria-selected') === 'true',
            /* a touch up to 44 px from the tab's middle, above and below, lands on the tab */
            hit: [-1, 1].map(side => {
                const r = el.getBoundingClientRect();
                const at = r.top + r.height / 2 + side * 21;
                return document.elementFromPoint(r.left + r.width / 2, at) === el;
            }),
        })),
        plate: one('.map-place-caption:not(.is-ghost)'),
        backButton: one('.map-viewing'),
        levelText: one('.level-bar-text'),
        unvisited: one('.map-floor-unvisited'),
        /* the rows its text takes: the distinct tops of the text's own line boxes */
        unvisitedRows: (() => {
            const el = document.querySelector('.map-floor-unvisited');
            if (!el) return 0;
            const range = document.createRange();
            range.selectNodeContents(el);
            return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size;
        })(),
        floorButtons: one('.map-floors'),
    };
}

const overlaps = (a, b) =>
    a.left < b.right - SLACK &&
    b.left < a.right - SLACK &&
    a.top < b.bottom - SLACK &&
    b.top < a.bottom - SLACK;
const inside = (inner, outer) =>
    inner.left >= outer.left - SLACK &&
    inner.right <= outer.right + SLACK &&
    inner.top >= outer.top - SLACK &&
    inner.bottom <= outer.bottom + SLACK;

/* MAP-310: another place's map: the player's floors and the place's own, in one row of 44 px tabs
 * when they fit, else one dropdown on the place listing them all in full (no wrapped row, no cut
 * name in the list); never over the tools or out of the Map; no name plate repeats the name and
 * no Back button is drawn */
function judgeViewed(label, m, { name, plainBarH }, fail) {
    /* the bar keeps its height: nothing under it moves when the place's tab is added */
    fail(
        Math.abs(m.barH - plainBarH) <= SLACK,
        `${label}: the top bar is ${m.barH} px high, ${plainBarH} before the place's tab`,
    );
    fail(m.plate === null, `${label}: the area name is said twice (a plate under the tab)`);
    fail(m.backButton === null, `${label}: a Back button is drawn`);
    if (m.select) {
        fail(m.tabs.length === 0, `${label}: a dropdown and tabs both`);
        fail(m.chosen === name, `${label}: the dropdown shows "${m.chosen}", not "${name}"`);
        fail(m.options.at(-1) === name, `${label}: the list does not hold the name in full`);
        fail(
            m.select.h >= 44 - SLACK,
            `${label}: the dropdown is ${Math.round(m.select.h)} px high`,
        );
        fail(inside(m.select, m.stage), `${label}: the dropdown leaves the Map`);
        if (m.tools)
            fail(!overlaps(m.select, m.tools), `${label}: the dropdown is under the tools`);
        return;
    }
    fail(
        m.tabs.length >= 2,
        `${label}: ${m.tabs.length} tabs, wanted the player's and the place's`,
    );
    fail(m.tabs.filter(t => t.selected).length === 1, `${label}: not exactly one tab selected`);
    fail(m.tabs.at(-1)?.selected === true, `${label}: the place's own tab is not the selected one`);
    const top = m.tabs[0]?.top ?? 0;
    for (const [i, tab] of m.tabs.entries()) {
        fail(Math.abs(tab.top - top) <= SLACK, `${label}: tab ${i + 1} wraps to another row`);
        fail(
            tab.w >= 44 - SLACK && tab.hit.every(Boolean),
            `${label}: tab ${i + 1} is no 44 px target (${Math.round(tab.w)}x${Math.round(tab.h)} px, touch past it ${tab.hit.join('/')})`,
        );
        fail(inside(tab, m.stage), `${label}: tab ${i + 1} leaves the Map`);
        if (m.tools) fail(!overlaps(tab, m.tools), `${label}: tab ${i + 1} is under the tools`);
        for (const other of m.tabs.slice(i + 1))
            fail(!overlaps(tab, other), `${label}: two tabs overlap`);
    }
}

/* MAP-377, MAP-387: the line for a floor nobody has been on is a row of its own at the bottom of the
 * top bar, on one row, and meets no other label: not the place's plate, the floor buttons, the
 * tools, the level bar, however tall those make the bar (the Map's room under it can be short) */
function judgeUnvisited(label, m, fail) {
    const line = m.unvisited;
    fail(Boolean(line), `${label}: no "floor not visited" line drawn`);
    if (!line) return;
    fail(m.unvisitedRows === 1, `${label}: the line is ${m.unvisitedRows} rows, wanted one`);
    fail(inside(line, m.stage), `${label}: the line leaves the Map`);
    /* centred across the bar, and under every other part of it */
    fail(
        Math.abs((line.left + line.right) / 2 - (m.stage.left + m.stage.right) / 2) <= 1,
        `${label}: the line is not centred across the Map`,
    );
    for (const [what, r] of [
        ['place plate', m.caption],
        ['floor buttons', m.floorButtons],
        ['tools', m.tools],
        ['level bar', m.level],
        ['status bars', m.statusBars],
    ])
        if (r && r.w > 0) fail(!overlaps(line, r), `${label}: the line meets the ${what}`);
}

function judge(
    label,
    m,
    { bosses: expectBosses, level: expectLevel, viewed, plainBarH, unvisited },
    fail,
) {
    if (unvisited) judgeUnvisited(label, m, fail);
    if (viewed) judgeViewed(label, m, { name: viewed, plainBarH }, fail);
    fail(
        m.bossRows === 0,
        `${label}: ${m.bossRows} boss rows with ${expectBosses} bosses in the fight, wanted none (MAP-300)`,
    );
    fail(Boolean(m.level) === expectLevel, `${label}: level bar ${m.level ? 'drawn' : 'missing'}`);
    const named = [
        ['area name', m.caption],
        ['tools', m.tools],
        ['level bar', m.level],
    ].filter(([, r]) => r);
    for (let i = 0; i < named.length; i++)
        for (let j = i + 1; j < named.length; j++)
            fail(
                !overlaps(named[i][1], named[j][1]),
                `${label}: ${named[i][0]} and ${named[j][0]} overlap`,
            );
    for (const [what, r] of named) fail(inside(r, m.stage), `${label}: ${what} leaves the Map`);
    /* MAP-130: the area name first, the bars after it */
    if (m.caption && m.statusBars)
        fail(
            m.statusBars.top >= m.caption.bottom - SLACK,
            `${label}: the bars start above the end of the area name`,
        );
    /* MAP-131: slim: the level bar no wider than 420 px, the bars a small share of the Map */
    if (m.level) fail(m.level.w <= 420 + SLACK, `${label}: level bar ${m.level.w}px wide`);
    if (m.statusBars && m.statusBars.h > 0)
        fail(
            m.statusBars.h <= 120,
            `${label}: the bars are ${Math.round(m.statusBars.h)} px of the Map's ${Math.round(m.stage.h)}`,
        );
}

/* ITEMS-55: nothing leaves the strip, the bar's text whole */
function judgeStrip(label, s, fail) {
    fail(Boolean(s.strip), `${label}: no strip`);
    if (!s.strip) return;
    for (const [what, r] of s.parts)
        fail(
            r.left >= s.strip.left - SLACK && r.right <= s.strip.right + SLACK,
            `${label}: ${what} leaves the strip (${Math.round(r.right)} past ${Math.round(s.strip.right)})`,
        );
    fail(
        s.text !== null &&
            s.text.right <= s.strip.right + SLACK &&
            s.text.left >= s.strip.left - SLACK,
        `${label}: the level text leaves the strip`,
    );
    fail(!s.overflows, `${label}: the strip scrolls sideways`);
    fail(
        s.strip.right <= s.viewport + SLACK,
        `${label}: the strip runs off the screen (${Math.round(s.strip.right)} of ${s.viewport})`,
    );
    for (let i = 0; i < s.parts.length; i++)
        for (let j = i + 1; j < s.parts.length; j++)
            fail(
                !overlaps(s.parts[i][1], s.parts[j][1]),
                `${label}: ${s.parts[i][0]} and ${s.parts[j][0]} overlap`,
            );
}

function measureStrip() {
    const el = document.querySelector('.vitals-strip');
    if (!el) return { strip: null };
    const b = r => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    const parts = [...el.querySelectorAll('.vital, .vital-context')].flatMap((p, i) => [
        [`part ${i + 1}`, b(p.getBoundingClientRect())],
    ]);
    const text = el.querySelector('.level-bar-text');
    return {
        strip: b(el.getBoundingClientRect()),
        parts,
        text: text ? b(text.getBoundingClientRect()) : null,
        overflows: el.scrollWidth > el.clientWidth + 1,
        viewport: window.innerWidth,
    };
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    const { bars, strip } = await drawn();
    const live = await liveScript();
    const failures = [];
    let measured = 0;
    const browser = await chromium.launch();
    try {
        for (const win of WINDOWS) {
            const page = await browser.newPage({
                viewport: { width: win.width, height: win.height },
            });
            const html = body =>
                `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body>${body}</body></html>`;
            const variants = [
                { floors: false, bosses: 2, level: true },
                { floors: true, bosses: 2, level: true },
                { floors: false, bosses: 0, level: true },
                { floors: true, bosses: 1, level: false },
                { floors: false, bosses: 0, level: false, viewed: DEMO_LONGEST_NAME },
                { floors: true, bosses: 0, level: false, viewed: LONG_NAME },
                /* MAP-377: a floor nobody has been on, with a place plate and floor buttons */
                { floors: true, bosses: 0, level: true, unvisited: true, title: 'Fire Temple' },
                { floors: false, bosses: 0, level: false, unvisited: true, title: LONG_NAME },
                /* #687: Fire Temple's many floors wrap the bar to several rows, its plate low down */
                ...['Fire Temple', 'Great Bay Temple', "Ganon's Castle"].map(title => ({
                    floors: true,
                    floorCount: 9,
                    stageHeight: 200,
                    bosses: 0,
                    level: true,
                    unvisited: true,
                    title,
                })),
            ];
            for (const v of variants) {
                const label = `${win.name} ${v.floors ? 'with' : 'no'} floor buttons, ${v.bosses} bosses${v.level ? ' + level' : ''}${v.viewed ? ' + another place' : ''}${v.unvisited ? ` + floor not visited (${v.title}, ${v.floorCount ?? 3} floors)` : ''}`;
                let plainBarH = null;
                if (v.viewed) {
                    await page.setContent(html(bars({ ...v, viewed: undefined })));
                    plainBarH = (await page.evaluate(measure)).barH;
                    await page.setContent(html(''));
                    await page.addScriptTag({ content: live });
                    await page.evaluate(variant => window.mountBars(variant), v);
                    await page.waitForTimeout(100);
                } else await page.setContent(html(bars(v)));
                const m = await page.evaluate(measure);
                measured++;
                judge(label, m, { ...v, plainBarH }, (ok, msg) => ok || failures.push(msg));
            }
            /* the strip in its page column: the viewport less the page's side padding */
            const width = win.name === 'phone' ? win.width - 32 : 520;
            await page.setContent(
                html(`<div style="width:${width}px;margin:0 16px">${strip()}</div>`),
            );
            const s = await page.evaluate(measureStrip);
            measured++;
            judgeStrip(`${win.name} vitals strip`, s, (ok, msg) => ok || failures.push(msg));
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(`ui-check-map-bars: ${failures.length} failures\n  ${failures.join('\n  ')}`);
        process.exit(1);
    }
    console.log(
        `ui-check-map-bars: ${measured} layouts measured, no overlap, nothing cut or out of its strip`,
    );
}

await main();
