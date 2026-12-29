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
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';
import { plateFailures } from './place-plate.mjs';

/* In a remote demo the laptop's WebKit takes one client, the demo's own browsers (REMOTE-12), and
 * the PC has none: there ui-check-screens.mjs measures WebKit with the demo's. */
const engines = [
    ['chromium', () => chromium.launch()],
    ...(process.env[WEBKIT_PATH_ENV] ? [] : [['webkit', () => launchWebkit(webkit)]]),
];

async function main() {
    const failures = [];
    for (const [engine, launch] of engines) {
        const browser = await launch();
        try {
            failures.push(...(await plateFailures(browser, engine)));
        } finally {
            await browser.close();
        }
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-place-plate: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-place-plate: ${engines.map(([engine]) => engine).join(' and ')}, no line cut through (MAP-210)`,
    );
}

await main();
