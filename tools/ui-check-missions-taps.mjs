#!/usr/bin/env node
/*
 * Offline check of what a tap on Missions opens (missions-taps.mjs says what it measures), on a
 * phone (390 x 844) and an iPad (1180 x 820), in Chromium and WebKit, in the real built CSS. No
 * screenshot is kept, so no baseline is touched. Run `yarn build:web` first, then
 * `node tools/ui-check-missions-taps.mjs`.
 */
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';
import { tapFailures } from './missions-taps.mjs';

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
            failures.push(...(await tapFailures(browser, engine)));
        } finally {
            await browser.close();
        }
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-missions-taps: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-missions-taps: ${engines.map(([engine]) => engine).join(' and ')}, what a tap opens reads and is in view (MISSIONS-42, MISSIONS-53, MISSIONS-54, MISSIONS-75, MISSIONS-76, SPOILERS-59, MAP-488)`,
    );
}

await main();
