#!/usr/bin/env node
/**
 * The browser demo page, checked offline (docs/specs/demo-page.md): serves
 * packages/web/dist-demo, opens it at a laptop and a phone width in Chromium, and fails on:
 * a request that leaves the page's own origin or is refused by its policy (DEMO-08), the engine
 * and the app not side by side or not stacked (DEMO-13), a notice that isn't served (DEMO-10),
 * the app not drawing the recorded session (DEMO-03, DEMO-16).
 *
 *   yarn build && yarn build:demo && node tools/ui-check-demo-page.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'packages/web/dist-demo');
const TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.txt': 'text/plain',
    '.woff2': 'font/woff2',
};

const failures = [];
const expect = (ok, message) => {
    if (!ok) failures.push(message);
};

function serve() {
    const server = http.createServer((req, res) => {
        const rel = new URL(req.url ?? '/', 'http://x').pathname;
        const file = path.join(DIST, rel === '/' ? 'index.html' : rel);
        if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, {
            'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        });
        res.end(fs.readFileSync(file));
    });
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function openAt(browser, base, viewport, seen) {
    const page = await browser.newPage({ viewport });
    page.on('request', r => seen.requests.push(r.url()));
    page.on('pageerror', e => seen.errors.push(e.message));
    page.on('console', m => {
        /* a refused request or blocked script is a console error naming the policy */
        if (m.type() === 'error') seen.errors.push(m.text());
    });
    await page.goto(base);
    await page
        .getByText('Everything the guide knows')
        .click({ timeout: 15000 })
        .catch(() => {});
    await page
        .getByRole('button', { name: 'Continue' })
        .click({ timeout: 3000 })
        .catch(() => {});
    return page;
}

async function boxes(page) {
    const engine = await page.locator('.demo-engine').boundingBox();
    const app = await page.locator('#app').boundingBox();
    return { engine, app };
}

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
try {
    const seen = { requests: [], errors: [] };
    const wide = await openAt(browser, base, { width: 1100, height: 800 }, seen);
    await wide
        .getByText('E1M1: OUTER PRISON')
        .waitFor({ timeout: 15000 })
        .catch(() => {});
    const drew = await wide.getByText('E1M1: OUTER PRISON').count();
    expect(drew > 0, "DEMO-03, DEMO-16: the app did not draw the recorded session's map");
    const side = await boxes(wide);
    /* DEMO-13 */
    expect(
        side.app.x >= side.engine.x + side.engine.width - 1 && side.app.width > 300,
        `DEMO-13: at 1100px the engine and the app are not side by side (${JSON.stringify(side)})`,
    );
    const csp = await wide
        .locator('meta[http-equiv="Content-Security-Policy"]')
        .getAttribute('content');
    expect(
        csp?.includes("connect-src 'self'") &&
            csp.includes("default-src 'self'") &&
            !/https?:/.test(csp),
        'DEMO-08: the page has no policy of its own origin only',
    );
    for (const f of ['COPYING-freedoom.txt', 'GPL-2.0.txt', 'SOURCE-OFFER.txt']) {
        const r = await wide.request.get(new URL(`licences/${f}`, base).href);
        expect(r.status() === 200, `DEMO-10: licences/${f} is not served`);
    }
    const phone = await openAt(browser, base, { width: 390, height: 800 }, seen);
    const stacked = await boxes(phone);
    expect(
        stacked.app.y >= stacked.engine.y + stacked.engine.height - 1,
        `DEMO-13: at 390px the app is not below the engine (${JSON.stringify(stacked)})`,
    );
    const foreign = [...new Set(seen.requests.map(u => new URL(u)))]
        .filter(u => !['data:', 'blob:'].includes(u.protocol) && u.origin !== new URL(base).origin)
        .map(u => u.origin);
    expect(foreign.length === 0, `DEMO-08: requests left the page's origin: ${foreign.join(', ')}`);
    const policy = seen.errors.filter(e => /Content Security Policy/i.test(e));
    expect(policy.length === 0, `DEMO-08: the page's own policy refused something: ${policy[0]}`);
    expect(
        seen.errors.filter(e => !/404/.test(e)).length === 0,
        `the page logged errors: ${seen.errors.join(' | ')}`,
    );
} finally {
    await browser.close();
    server.close();
}
if (failures.length > 0) {
    console.error(failures.map(f => `FAIL ${f}`).join('\n'));
    process.exit(1);
}
console.log('demo page ok');
