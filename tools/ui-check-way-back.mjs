#!/usr/bin/env node
/*
 * Offline check of the way back from "Show on map" (docs/specs/map.md, MAP-310, MAP-658, MAP-659, #1586):
 * Next is at a place the player hasn't reached, two exits away. In the real built CSS, at a phone and an
 * iPad, in Chromium and WebKit: press "Show on map", then follow the white rings, each by a real tap where
 * it is drawn, to the player's own map. An exit off the screen can't be tapped, so it fails here. The page
 * is the app's own MapPanel and joins over a made-up game (packages/web/src/testing/wayMap.tsx). Run
 * `yarn build:web` first, then `node tools/ui-check-way-back.mjs`; MABEL_WAY_BACK_SHOTS names a folder for
 * pictures.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'http://way.test';
const SIZES = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 1180, height: 820 },
];
const ENGINES = [
    ['Chromium', () => chromium.launch()],
    /* a run on the PC drives the laptop's WebKit, which the demo has to itself */
    ...(process.env[WEBKIT_PATH_ENV] ? [] : [['WebKit', () => launchWebkit(webkit)]]),
];
/* what each map on the way must show: its name, and the exit that leads on to the player */
const WAY = [
    { place: 'Green Ranch', back: 'Exit to Long Road' },
    { place: 'Long Road', back: 'Exit to Broad Field' },
];
const HOME = 'Broad Field';
const GROUND =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#3c5a32"/></svg>';

const ENTRY = `
import { createRoot } from 'react-dom/client';
import { WayMap } from './packages/web/src/testing/wayMap.tsx';
createRoot(document.getElementById('host')).render(
    <WayMap asked={{ locationId: 'ranch', pinId: 'rider' }} />,
);
`;

async function wayPage() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'way-back.tsx' },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: { 'process.env.NODE_ENV': '"production"' },
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    const css = builtStylesheet(
        path.join(ROOT, 'packages/web/dist/assets'),
        path.join(ROOT, 'packages/web/src/styles.css'),
    );
    return {
        script: out.outputFiles[0].text,
        html: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}#host{height:100vh;box-sizing:border-box;padding-top:30px}.ask-for-pin{position:fixed;top:0;left:0;height:30px}</style></head><body style="margin:0"><div id="host" class="fm-app"></div></body></html>`,
    };
}

/* runs in the page: the map shown, and where each white ring can be tapped (null: covered, or off the screen) */
function look() {
    const text = selector => document.querySelector(selector)?.textContent ?? '';
    const rings = [...document.querySelectorAll('.map-landmark.is-here-pin')].map(ring => {
        const box = ring.getBoundingClientRect();
        const at = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        const onTop = document.elementFromPoint(at.x, at.y);
        return {
            says: ring.getAttribute('aria-label') ?? '',
            at: onTop && ring.contains(onTop) ? at : null,
        };
    });
    /* tabs that don't fit are one list (MAP-310) */
    const listed = document.querySelector('.fm-map-panel select')?.selectedOptions[0]?.label ?? '';
    const place = `${text('.seg-viewed')} ${listed} ${text('.map-place-caption')}`.trim();
    return { place, rings };
}

/** Follows the rings home, and says what went wrong, in words. */
async function walkBack(page, picture) {
    await page.locator('.map-landmark').first().waitFor();
    await picture('0-own-map');
    await page.getByRole('button', { name: 'Show on map' }).tap();
    for (const [index, { place, back }] of WAY.entries()) {
        await page.waitForTimeout(600);
        await picture(`${index + 1}-${place.replace(' ', '-')}`);
        const shown = await page.evaluate(look);
        if (!shown.place.includes(place)) return `the Map shows "${shown.place}", not ${place}`;
        const ring = shown.rings.find(({ says }) => says === `${back}, the way back to you`);
        if (!ring) return `${place} marks no "${back}" as the way back`;
        if (!ring.at) return `"${back}" on ${place} is off the screen or covered`;
        await page.touchscreen.tap(ring.at.x, ring.at.y);
    }
    await page.waitForTimeout(600);
    await picture('3-own-map-again');
    const end = await page.evaluate(look);
    return end.place.includes(HOME) ? null : `the last tap shows "${end.place}", not ${HOME}`;
}

async function main() {
    const built = await wayPage();
    const shots = process.env.MABEL_WAY_BACK_SHOTS;
    const failures = [];
    let walked = 0;
    for (const [engine, launch] of ENGINES) {
        const browser = await launch();
        try {
            for (const { name, width, height } of SIZES) {
                const at = `${engine} ${name}`;
                const context = await browser.newContext({
                    viewport: { width, height },
                    hasTouch: true,
                });
                const page = await context.newPage();
                page.on('pageerror', error => failures.push(`${at}: ${error.message}`));
                await page.route('**/*', route => {
                    const { pathname } = new URL(route.request().url());
                    if (pathname === '/')
                        return route.fulfill({ contentType: 'text/html', body: built.html });
                    if (pathname.endsWith('.svg'))
                        return route.fulfill({ contentType: 'image/svg+xml', body: GROUND });
                    return route.fulfill({ status: 404, body: '' });
                });
                await page.goto(`${ORIGIN}/`);
                await page.addScriptTag({ content: built.script });
                const wrong = await walkBack(page, async step => {
                    if (shots)
                        await page.screenshot({
                            path: path.join(shots, `${engine}-${name}-${step}.png`),
                        });
                });
                if (wrong) failures.push(`${at}: ${wrong}`);
                else walked++;
                await context.close();
            }
        } finally {
            await browser.close();
        }
    }
    if (walked === 0) failures.push('no way back was walked');
    if (failures.length > 0) {
        console.error(`ui-check-way-back: ${failures.length} failures\n  ${failures.join('\n  ')}`);
        process.exit(1);
    }
    console.log(
        `ui-check-way-back: ${ENGINES.map(([engine]) => engine).join(' and ')}, ${walked} ways walked from "Show on map" to the player's own map (MAP-310, MAP-658, MAP-659)`,
    );
}

await main();
