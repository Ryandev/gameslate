#!/usr/bin/env node
/*
 * Offline check of the Map's place plate (docs/specs/map.md, MAP-210), at a phone (390 x 844) in
 * Chromium and WebKit, in the real built CSS. A name longer
 * than any map's is drawn through the real MapTopBar (the page of ui-check-map-bars-entry.mjs). The plate's clip
 * box (its padding box, where overflow cuts) may be no taller than two lines, so no part of a third
 * line shows under the second; and the name must really need more than two lines, or nothing was
 * tested. No screenshot is taken, so no baseline is touched. Run `yarn build:web` first, then
 * `node tools/ui-check-place-plate.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { drawn } from './ui-check-map-bars-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/* three lines in any font: the page has no web font, and "Dragon Roost Cavern Gohma Boss Room" alone
 * fits two in some machines' own (a laptop's demo failed on it, CI's didn't) */
const NAME = 'Dragon Roost Cavern Gohma Boss Room, the Upper Gallery beyond the Second Bridge';
/* sub-pixel rounding is not a sliver of a third line */
const SLACK = 0.75;

/* runs in the page */
function measure() {
    const el = document.querySelector('.map-place-caption');
    if (!el) return null;
    return {
        clip: el.clientHeight,
        line: parseFloat(window.getComputedStyle(el).lineHeight),
        textHeight: el.scrollHeight,
    };
}

async function main() {
    const sheet = builtStylesheet(
        path.join(ROOT, 'packages/web/dist/assets'),
        path.join(ROOT, 'packages/web/src/styles.css'),
    );
    const { bars } = await drawn();
    const markup = bars({ floors: false, bosses: 0, level: false, title: NAME });
    const failures = [];
    let measured = 0;
    for (const [engine, type] of [
        ['chromium', chromium],
        ['webkit', webkit],
    ]) {
        const browser = await type.launch();
        try {
            const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
            await page.setContent(
                `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body>${markup}</body></html>`,
            );
            const m = await page.evaluate(measure);
            if (m === null) {
                failures.push(`${engine}: no place plate was drawn`);
                continue;
            }
            measured++;
            if (m.clip > 2 * m.line + SLACK)
                failures.push(
                    `${engine}: the plate clips at ${m.clip}px, over two lines (${2 * m.line}px)`,
                );
            if (m.textHeight <= 2 * m.line + SLACK)
                failures.push(`${engine}: the long name fits two lines, so nothing was tested`);
        } finally {
            await browser.close();
        }
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-place-plate: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(`ui-check-place-plate: ${measured} engines, no line cut through (MAP-210)`);
}

await main();
