#!/usr/bin/env node
/**
 * The front page's pictures of the app (docs/specs/site.md, SITE-05): taken from the built demo
 * at a phone's and a tablet's size in a headless browser, so they are the real app with the demo's own data (Freedoom,
 * BSD) and nothing else, and are never committed. The engine and the plugin's live code are left
 * out for the pictures (answered 404 here, as in a build without them), so the app shows the
 * demo's recording of Freedoom's first level and the pictures are the same each run. The map is
 * built by the asset code of the plugin release plugins.lock.json pins, the one the recording was
 * taken with and the one a player installs (the Pages build's demo may run another commit's, for
 * the live engine: tools/demo-plugin/COMMIT). Before each
 * picture it checks the app shows what the page says of it (SITE-08, SITE-09: tools/site/shots.mjs).
 *
 *   yarn build && yarn build:demo && node tools/site-shots.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { DEMO_PLUGIN } from './demo-snapshot.mjs';
import {
    DEVICES,
    SHOTS,
    shotButtons,
    shotFile,
    shotProblems,
    textInPicture,
} from './site/shots.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'packages/web/dist-demo');
const OUT = path.join(DIST, 'shots');
/* the map is built in the browser from the WAD: the demo's own limit, and a margin */
const MAP_MS = 210_000;
const SETTLE_MS = 1500;
/* a tablet is drawn smaller on the page than a phone is, so its picture needs less */
const SHARPNESS = { phone: 2, tablet: 1.5 };
const TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.wasm': 'application/wasm',
};
/* the files that would make the app live: left out, so it shows the recording */
const LEFT_OUT = new Set(['/demo/engine/engine.json', '/demo/plugin/live.js']);
/* the released plugin's asset code (yarn build fetched it, checked against its sha256) */
const RELEASED = {
    '/demo/plugin/assets.js': path.join(ROOT, `dist/plugins/${DEMO_PLUGIN}/assets.js`),
};

for (const file of Object.values(RELEASED)) {
    if (!fs.existsSync(file)) throw new Error(`no ${file}: run yarn build first`);
}

const server = http.createServer((req, res) => {
    const rel = new URL(req.url ?? '/', 'http://x').pathname;
    const file = RELEASED[rel] ?? path.join(DIST, rel.endsWith('/') ? `${rel}index.html` : rel);
    const inside = file.startsWith(DIST + path.sep) || RELEASED[rel] !== undefined;
    if (LEFT_OUT.has(rel) || !inside || !fs.existsSync(file)) {
        res.writeHead(404).end();
        return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    res.end(fs.readFileSync(file));
});
/* the labels of the questions Chat suggests, from the pack's data the demo recorded, a line each */
function chipLabels(dataFile) {
    const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    /* a route's body is recorded as the text the daemon sent */
    const body = data.routes?.[`/api/packs/${data.gameId}`]?.body;
    const chips = typeof body === 'string' ? JSON.parse(body).catalogue?.chips : undefined;
    if (!Array.isArray(chips)) throw new Error(`${dataFile} records no chips for ${data.gameId}`);
    return chips.map(c => c.label).join('\n');
}

/* the app's shown text, piece by piece, with how far down the app each piece ends */
function textPieces(app) {
    return app.evaluate(el => {
        const top = el.getBoundingClientRect().top;
        /* 4: NodeFilter.SHOW_TEXT, a browser global this node script has no name for */
        const walk = document.createTreeWalker(el, 4);
        const range = document.createRange();
        const pieces = [];
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            range.selectNodeContents(n);
            const box = range.getBoundingClientRect();
            if (box.height > 0)
                pieces.push({
                    text: n.textContent ?? '',
                    bottom: box.bottom - top,
                    heardOnly: n.parentElement?.closest('.visually-hidden') != null,
                });
        }
        return pieces;
    });
}

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/demo/`;
const browser = await chromium.launch();
const packText = chipLabels(path.join(DIST, 'demo/demo-data.json'));

/* the app alone over the whole window, as the front page's own screens show it (SITE-25): at the
 * top of its window the demo's stage takes its layout from itself */
async function openApp(device, size) {
    const page = await browser.newPage({ viewport: size, deviceScaleFactor: SHARPNESS[device] });
    await page.goto(`${base}?stage`);
    await page.evaluate(({ width, height }) => {
        const app = { left: 0, top: 0, width, height };
        const type = 'gameslate-stage:layout';
        window.postMessage(
            { type, app, game: { ...app, width: 0, height: 0 } },
            window.location.origin,
        );
    }, size);
    await page.locator('html[data-stage="placed"][data-app="ready"]').waitFor({ timeout: MAP_MS });
    /* the first level draws as soon as its part is built (MAP-52), well before the build ends */
    await page
        .locator('[data-testid=demo-loading]')
        .waitFor({ state: 'detached', timeout: MAP_MS });
    await page.getByText('E1M1: OUTER PRISON').first().waitFor({ timeout: MAP_MS });
    return page;
}

async function take(page, shot) {
    const app = page.locator('#app');
    const height = shot.height ?? DEVICES[shot.device].height;
    await page.locator(`[data-panel-tab="${shot.panel}"]`).first().click();
    const buttons = shotButtons(shot).map(t =>
        page.locator(`.panel-tools button[title^="${t.title}"]`),
    );
    /* a button not there (or not one) is read as missing, and refused below */
    const there = await Promise.all(buttons.map(async b => (await b.count()) === 1));
    const pressed = buttons.slice(0, (shot.toggles ?? []).length).filter((_, i) => there[i]);
    for (const b of pressed) await b.click();
    /* the panel's own drawing settles (the map fits itself, the tilt eases in) */
    await page.waitForTimeout(SETTLE_MS);
    const seen = {
        buttons: await Promise.all(
            buttons.map((b, i) =>
                there[i]
                    ? b.evaluate(el => ({
                          text: el.textContent ?? '',
                          active: el.classList.contains('active'),
                      }))
                    : undefined,
            ),
        ),
        panelText: textInPicture(await textPieces(app), height),
        packText,
        aboveTop: shot.above
            ? await app
                  .locator(shot.above)
                  .boundingBox()
                  .then(b => b?.y)
            : undefined,
    };
    const problems = shotProblems(shot, seen);
    if (problems.length > 0) throw new Error(`${shot.id}: ${problems.join('; ')}`);
    await page.screenshot({
        path: path.join(OUT, shotFile(shot)),
        clip: { x: 0, y: 0, width: DEVICES[shot.device].width, height },
    });
    for (const b of pressed.reverse()) await b.click();
    console.log(shotFile(shot));
}

try {
    fs.mkdirSync(OUT, { recursive: true });
    for (const [device, size] of Object.entries(DEVICES)) {
        const page = await openApp(device, size);
        for (const shot of SHOTS.filter(s => s.device === device)) await take(page, shot);
        await page.close();
    }
} finally {
    await browser.close();
    server.close();
}
