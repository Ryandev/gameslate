#!/usr/bin/env node
/*
 * Offline check of the Map's bars (docs/specs/map.md, MAP-130, MAP-131; MAP-300: no boss row; ITEMS-55's
 * wrapping strip), at a phone (390 px) and iPad landscape (1180 x 820), in the real built CSS.
 * The demo games have no boss and no level counters, so the page is made by hand: the real
 * MapTopBar, MapStatusBars and VitalsStrip drawn to markup with two bosses, a level counter pair
 * and a long area name, put in the built stylesheet's .map-stage and .vitals-strip. It asserts with
 * getBoundingClientRect that the area name, each boss row and the level bar do not overlap, that
 * a boss is one row with its name, bar and amount inside it and its name not cut, that the
 * sizes hold (name 16 px, bar 12 px, level bar no wider than 420 px, the bars' share of the Map),
 * and that nothing leaves the strip. No screenshot is taken, so no baseline is touched.
 * Run `yarn build:web` first, then `node tools/ui-check-map-bars.mjs`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { drawn } from './ui-check-map-bars-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');

const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');

const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 1180, height: 820 },
];
/* what a bar says may not be cut off, and a rounding of a sub-pixel is not an overlap */
const SLACK = 0.5;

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
    const bossRows = [...document.querySelectorAll('.boss-bar')].map(row => {
        const name = row.querySelector('.boss-bar-name');
        const track = row.querySelector('.boss-bar-track');
        const amount = row.querySelector('.boss-bar-amount');
        return {
            text: name.textContent,
            amountText: amount.textContent,
            row: box(row),
            name: box(name),
            track: track ? box(track) : null,
            amount: box(amount),
            nameCut: name.scrollWidth > name.clientWidth + 1,
            nameSize: parseFloat(window.getComputedStyle(name).fontSize),
            amountSize: parseFloat(window.getComputedStyle(amount).fontSize),
        };
    });
    return {
        stage: one('.map-stage'),
        caption: one('.map-place-caption'),
        tools: one('.panel-tools'),
        floors: one('.map-floors-and-place'),
        statusBars: one('.map-status-bars'),
        bossRows,
        level: one('.level-bar'),
        levelText: one('.level-bar-text'),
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

function judge(label, m, { bosses: expectBosses, level: expectLevel }, fail) {
    fail(
        m.bossRows.length === 0,
        `${label}: ${m.bossRows.length} boss rows with ${expectBosses} bosses in the fight, wanted none (MAP-300)`,
    );
    fail(Boolean(m.level) === expectLevel, `${label}: level bar ${m.level ? 'drawn' : 'missing'}`);
    const named = [
        ['area name', m.caption],
        ['tools', m.tools],
        ...m.bossRows.map((b, i) => [`boss ${i + 1} row`, b.row]),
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
    m.bossRows.forEach((b, i) => {
        const at = `${label}: boss ${i + 1} (${b.text})`;
        /* MAP-130: one row, name then bar then amount, in order and inside the row */
        fail(
            b.name.right <= (b.track ?? b.amount).left + SLACK &&
                (!b.track || b.track.right <= b.amount.left + SLACK),
            `${at}: name, bar and amount are not in a row left to right`,
        );
        fail(
            [b.name, b.track, b.amount].filter(Boolean).every(r => inside(r, b.row)),
            `${at}: a part leaves its row`,
        );
        fail(!b.nameCut, `${at}: the name is cut off`);
        /* MAP-121: name 16 px or more, bar 12 px or more */
        fail(b.nameSize >= 16 && b.amountSize >= 16, `${at}: text under 16 px`);
        fail(!b.track || b.track.h >= 12 - SLACK, `${at}: bar under 12 px high`);
        fail(b.track !== null, `${at}: no bar drawn for a boss with a full amount`);
        /* MAP-121: a thousands separator */
        fail(
            /^[\d,]+( \/ [\d,]+)?$/.test(b.amountText) && b.amountText.includes(','),
            `${at}: amount "${b.amountText}" has no thousands separator`,
        );
    });
    /* MAP-130: a small gap between two bosses, not touching and not far apart */
    if (m.bossRows.length === 2) {
        const gap = m.bossRows[1].row.top - m.bossRows[0].row.bottom;
        fail(gap >= 2 - SLACK && gap <= 12, `${label}: ${gap}px between the bosses`);
    }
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
    const css = fs.readdirSync(ASSETS).find(f => f.endsWith('.css'));
    if (!css) throw new Error('no built stylesheet: run `yarn build:web` first');
    if (fs.statSync(path.join(ASSETS, css)).mtimeMs < fs.statSync(SRC_CSS).mtimeMs)
        throw new Error(
            'the built stylesheet is older than styles.css: run `yarn build:web` first',
        );
    const sheet = fs.readFileSync(path.join(ASSETS, css), 'utf8');
    const { bars, strip } = await drawn();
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
            ];
            for (const v of variants) {
                const label = `${win.name} ${v.floors ? 'with' : 'no'} floor buttons, ${v.bosses} bosses${v.level ? ' + level' : ''}`;
                await page.setContent(html(bars(v)));
                const m = await page.evaluate(measure);
                measured++;
                judge(label, m, v, (ok, msg) => ok || failures.push(msg));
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
