/*
 * A place with many floors, at phone and iPad sizes (MAP-15, MAP-16, MAP-38): its floors are buttons on
 * one line where they fit, else one dropdown with a 44 px touch area, never a heap of lines over
 * the map; no button repeats the place's name. The demo's Woodfall Temple has seven floors named
 * "Woodfall Temple - <part>" (tools/fixtures/zelda-demo/README.md).
 */

import path from 'node:path';
import { openPanel } from './ui-check-nav.mjs';
import { IPAD_LANDSCAPE, PHONE } from './ui-check-slots.mjs';

const IPAD_PORTRAIT = { width: IPAD_LANDSCAPE.height, height: IPAD_LANDSCAPE.width };
const TOUCH_PX = 44;

/* the demo games with such a place, and what each screen has room for */
export const FLOOR_LIST_GAMES = {
    '2ship2harkinian': [
        { name: 'phone', viewport: PHONE, want: 'dropdown' },
        { name: 'ipad-portrait', viewport: IPAD_PORTRAIT, want: 'dropdown' },
        { name: 'ipad', viewport: IPAD_LANDSCAPE, want: 'buttons' },
    ],
};

/** What the floors show as, measured in the page. */
function measureFloors() {
    const shown = el => el && el.getClientRects().length > 0;
    const box = el => {
        const r = el.getBoundingClientRect();
        return {
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            h: r.height,
            w: r.width,
        };
    };
    const buttons = [...document.querySelectorAll('.map-floors button.fl-btn')].filter(shown);
    const select = document.querySelector('.map-floors select.fl-select');
    const tools = document.querySelector('.map-bar-top > .panel-tools');
    const plate = [
        ...document.querySelectorAll('.map-floors .seg-floors:not(.floor-measure)'),
    ].find(shown);
    return {
        place: document.querySelector('.map-place-caption')?.textContent.trim() ?? '',
        buttons: buttons.map(b => ({ text: b.textContent.trim(), top: Math.round(box(b).top) })),
        select: shown(select)
            ? { ...box(select), options: [...select.options].map(o => o.textContent.trim()) }
            : null,
        plate: plate ? box(plate) : null,
        tools: tools ? box(tools) : null,
    };
}

/* "<place> - …" (any case) on a floor's label: the place said twice (MAP-15) */
const repeatsPlace = (label, place) =>
    [' - ', ' – ', ' — ', ': '].some(sep =>
        label.toLowerCase().startsWith(`${place}${sep}`.toLowerCase()),
    );

/** Checks one screen size against what it should show; `at` names it in a failure. */
function checkMeasured(m, { want, at, report }) {
    const shows = m.select ? 'dropdown' : m.buttons.length ? 'buttons' : 'nothing';
    /* MAP-16 */
    report(shows === want, `${at}: the floors show as ${shows}, not ${want}`);
    const lines = new Set(m.buttons.map(b => b.top)).size;
    report(lines <= 1, `${at}: the floor buttons run to ${lines} lines`);
    if (m.plate && m.tools)
        report(
            m.plate.right <= m.tools.left || m.plate.top >= m.tools.bottom,
            `${at}: the floors run under the map's tools`,
        );
    if (m.select)
        report(
            m.select.h >= TOUCH_PX && m.select.w >= TOUCH_PX,
            `${at}: the floor dropdown's touch area is ${Math.round(m.select.w)}x${Math.round(m.select.h)}`,
        );
    /* MAP-15 */
    const place = m.place.replace(/^Last played · /, '');
    for (const label of [...m.buttons.map(b => b.text), ...(m.select?.options ?? [])]) {
        report(!repeatsPlace(label, place), `${at}: the floor "${label}" repeats the place's name`);
        /* MAP-38: a floor that gives levels shows its own, never the level the caption names */
        report(
            label.toLowerCase() !== place.toLowerCase(),
            `${at}: the floor "${label}" is the caption's level said twice`,
        );
    }
}

/** Every screen size the game is held to, in a fresh page each, Chrome or WebKit. */
export async function checkFloorList({ browser, engine, game, url, ready, expect, outDir }) {
    const report = (ok, msg) => expect(game, ok, msg);
    for (const { name, viewport, want } of FLOOR_LIST_GAMES[game] ?? []) {
        const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
        const page = await ctx.newPage();
        await page.goto(url);
        await ready(page);
        await openPanel(page, 'Map');
        await page.waitForSelector('.map-floors');
        await page.waitForTimeout(300);
        const m = await page.evaluate(measureFloors);
        checkMeasured(m, { want, at: `${engine} ${name}`, report });
        await page.screenshot({
            path: path.join(outDir, `demo-${game}-floors-${engine}-${name}.png`),
        });
        await ctx.close();
    }
}
