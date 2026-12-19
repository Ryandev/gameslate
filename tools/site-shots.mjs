#!/usr/bin/env node
/**
 * The front page's pictures of the app (docs/specs/site.md, SITE-05): taken from the built demo
 * in a phone-sized headless browser, so they are the real app with the demo's own data (Freedoom,
 * BSD) and nothing else, and are never committed. The engine and the plugin's live code are left
 * out for the pictures (answered 404 here, as in a build without them), so the app shows the
 * demo's recording of Freedoom's first level and the pictures are the same each run.
 *
 *   yarn build && yarn build:demo && node tools/site-shots.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { SHOTS } from './site/page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'packages/web/dist-demo');
const OUT = path.join(DIST, 'shots');
/* the map is built in the browser from the WAD: the demo's own limit, and a margin */
const MAP_MS = 210_000;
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

const server = http.createServer((req, res) => {
    const rel = new URL(req.url ?? '/', 'http://x').pathname;
    const file = path.join(DIST, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (LEFT_OUT.has(rel) || !file.startsWith(DIST + path.sep) || !fs.existsSync(file)) {
        res.writeHead(404).end();
        return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    res.end(fs.readFileSync(file));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/demo/`;
const browser = await chromium.launch();
try {
    const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
    });
    await page.goto(base);
    await page.getByText('E1M1: OUTER PRISON').first().waitFor({ timeout: MAP_MS });
    await page.locator('[data-testid=demo-loading]').waitFor({ state: 'detached' });
    fs.mkdirSync(OUT, { recursive: true });
    for (const shot of SHOTS) {
        await page.locator(`[data-panel-tab="${shot.panel}"]`).first().click();
        /* the panel's own drawing settles (the map fits itself) */
        await page.waitForTimeout(1500);
        await page.locator('#app').screenshot({ path: path.join(OUT, shot.file) });
        console.log(`${shot.file}: ${shot.alt}`);
    }
} finally {
    await browser.close();
    server.close();
}
