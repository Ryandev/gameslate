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
    '.wasm': 'application/wasm',
};

/* the page is served below a folder, as GitHub Pages serves a project site: an address that
 * climbs out of it (an absolute /fonts/..) finds nothing here, as it would not there */
const SUBPATH = '/gameslate/';
const liveBuilt = fs.existsSync(path.join(DIST, 'plugin/live.js'));
const engineBuilt = fs.existsSync(path.join(DIST, 'engine/engine.json'));

/* the map is built in the browser from the WAD (DEMO-07): seconds, longer on a loaded machine */
/* longer than the page's own limit (MAP_BUILD_LIMIT_MS in buildMap.ts, 180 s) and a margin: a
 * stuck build says its own reason (DEMO-21) before this gives up */
const MAP_MS = 180_000 + 30_000;
const failures = [];
const expect = (ok, message) => {
    if (!ok) failures.push(message);
};

function serve() {
    const server = http.createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://x').pathname;
        const rel = url.startsWith(SUBPATH) ? url.slice(SUBPATH.length - 1) : null;
        const file = rel === null ? DIST : path.join(DIST, rel === '/' ? 'index.html' : rel);
        if (
            rel === null ||
            !file.startsWith(DIST) ||
            !fs.existsSync(file) ||
            fs.statSync(file).isDirectory()
        ) {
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

/* Everything the page did, kept so a failure on a machine nobody can see (a CI runner) says what
 * the page showed: every console message, page error, refused request and Worker, in order. */
let lastPage = null;
const trail = [];
const note = line => trail.push(`${((Date.now() - STARTED) / 1000).toFixed(1)}s ${line}`);
const STARTED = Date.now();
const OUT_DIR = process.env.GAMESLATE_CHECK_OUT ?? path.join(ROOT, 'check-out');

/* writes what the page shows and the trail, and a picture, to OUT_DIR (CI uploads it on failure) */
async function dumpPage(page, name) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    /* one small evaluation each, so a failing one does not hide the rest */
    const ask = (key, fn) =>
        page.evaluate(fn).then(
            v => [key, v],
            e => [key, `threw: ${e}`],
        );
    const visible = Object.fromEntries(
        await Promise.all([
            ask('map', () => document.querySelector('#app')?.innerText.slice(0, 600)),
            ask('appHtml', () =>
                (document.querySelector('#app .fm-topbar')?.nextElementSibling?.outerHTML ?? '')
                    .replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>')
                    .slice(0, 3500),
            ),
            ask('imgs', () => document.querySelectorAll('#app img').length),
            ask('canvases', () =>
                [...document.querySelectorAll('#app canvas')].map(c => `${c.width}x${c.height}`),
            ),
            ask('dialogs', () =>
                [...document.querySelectorAll('[role=dialog]')].map(d => d.innerText.slice(0, 80)),
            ),
            ask('readings', () =>
                document.querySelector('[data-testid=live-status]')?.getAttribute('data-readings'),
            ),
            ask('live', () => document.querySelector('[data-testid=live-status]')?.textContent),
            ask('tics', () => document.querySelector('[data-testid=tics]')?.textContent),
        ]),
    );

    fs.writeFileSync(
        path.join(OUT_DIR, `${name}.txt`),
        `${JSON.stringify(visible, null, 2)}\n\n${trail.join('\n')}\n`,
    );
    await page.screenshot({ path: path.join(OUT_DIR, `${name}.png`) }).catch(() => {});
    console.error(`what the page shows (${name}): ${JSON.stringify(visible)}`);
    console.error(`the last of its trail:\n${trail.slice(-25).join('\n')}`);
}

async function openAt(browser, base, viewport, seen) {
    const page = await browser.newPage({ viewport });
    lastPage = page;
    page.on('console', m => note(`console ${m.type()}: ${m.text()} ${m.location().url}`));
    page.on('pageerror', e => note(`pageerror: ${e.message}`));
    page.on('requestfailed', r => note(`request failed: ${r.url()} ${r.failure()?.errorText}`));
    page.on('response', r => {
        if (r.status() >= 400) note(`HTTP ${r.status()} ${r.url()}`);
    });
    page.on('worker', w => {
        note(`worker started ${w.url()}`);
        w.on('close', () => note(`worker closed ${w.url()}`));
    });
    page.context().on('request', r => seen.requests.push(r.url()));
    /* the engine's frame asks for the pointer when the game starts; a headless browser says no (an
     * uncaught rejection naming no address), so it is allowed only in a build that has an engine */
    const pointerLock = text =>
        engineBuilt &&
        /^The root document of this element is not valid for pointer lock/.test(text);
    page.on('pageerror', e => {
        if (!pointerLock(e.message)) seen.errors.push(e.message);
    });
    page.on('console', m => {
        /* a refused request or blocked script is a console error naming the policy */
        if (m.type() !== 'error') return;
        /* the one 404 a build with no engine is allowed: the engine's own description */
        const url = m.location().url;
        const noEngineJson = !engineBuilt && url.endsWith('/engine/engine.json');
        /* and the plugin's live code, which a build made for a pull request does not have (the
         * page then shows the recording, as designed) */
        const noLive = !liveBuilt && url.endsWith('/plugin/live.js');
        if ((noEngineJson || noLive) && /404/.test(m.text())) return;
        if (pointerLock(m.text())) return;
        seen.errors.push(`${m.text()} ${url}`);
    });
    await page.goto(base);
    /* nothing here answers the app's spoiler question: the demo must (DEMO-27) */
    return page;
}

/* the map's own left/top, which is where a pan shows */
const mapAt = page =>
    page.evaluate(() => {
        const vp = document.querySelector('.map-stage .map-viewport');
        return vp
            ? [parseFloat(vp.style.left), parseFloat(vp.style.top), parseFloat(vp.style.width)]
            : null;
    });

const liveAttr = (page, name) =>
    page
        .getByTestId('live-status')
        .getAttribute(name, { timeout: 1000 })
        .catch(() => null);

async function zoomUntilItHolds(page, zoomIn) {
    /* the live line's first readings replace what the app holds and put its camera back: wait for
     * them, and press again until the zoom is seen to hold (a runner is slower than a laptop) */
    if (engineBuilt && liveBuilt) {
        await page
            .waitForFunction(
                () =>
                    Number(
                        document
                            .querySelector('[data-testid=live-status]')
                            ?.getAttribute('data-readings'),
                    ) >= 3,
                undefined,
                { timeout: 60000 },
            )
            .catch(() => {});
    }
    const fitted = (await mapAt(page))?.[2] ?? 0;
    /* pressed in the page, not with the pointer: on some layouts the stage is wider than the
     * window and the button is off its edge (the layout is its own matter) */
    const tried = [];
    for (let attempt = 0; attempt < 6; attempt++) {
        for (let i = 0; i < 3; i++) await zoomIn.evaluate(b => b.click());
        await page.waitForTimeout(400);
        const now = await mapAt(page);
        tried.push(`${now?.[2]}@${await liveAttr(page, 'data-readings')}`);
        if ((now?.[2] ?? 0) > fitted * 1.5) break;
    }
    expect(
        ((await mapAt(page))?.[2] ?? 0) > fitted * 1.5,
        `MAP-42: the map did not zoom in (width from ${fitted}: ${tried.join(', ')})`,
    );
}

async function dragMap(page) {
    /* zoomed in (the whole map fits at 1x, so there is nothing to pan until then) */
    const zoomIn = page.getByRole('button', { name: /zoom in|^\+$/i }).last();
    await zoomUntilItHolds(page, zoomIn);
    const marker = await page.evaluate(() => {
        const stage = document.querySelector('.map-stage')?.getBoundingClientRect();
        if (!stage) return null;
        for (const el of document.querySelectorAll('.map-stage .map-landmark')) {
            const r = el.getBoundingClientRect();
            const x = r.x + r.width / 2;
            const y = r.y + r.height / 2;
            const inside =
                x > stage.x + 60 &&
                x < Math.min(stage.right, window.innerWidth) - 60 &&
                y > stage.y + 120 &&
                y < stage.bottom - 120;
            if (inside && document.elementFromPoint(x, y)?.closest('.map-landmark') === el)
                return { x, y };
        }
        return null;
    });
    const zoomed = await mapAt(page);
    expect(
        marker !== null,
        `MAP-42: no marker on the zoomed map to drag from (map at ${JSON.stringify(zoomed)})`,
    );
    if (!marker) return dumpPage(page, 'no-marker');
    const before = await mapAt(page);
    /* what the page's own mouse events were, if the pan does not happen */
    await page.evaluate(() => {
        const seen = (window.__mouseSeen = { down: '', move: 0, up: 0 });
        window.addEventListener(
            'mousedown',
            e => (seen.down = `${e.target?.className} ${e.button}`),
            true,
        );
        window.addEventListener('mousemove', () => (seen.move += 1), true);
        window.addEventListener('mouseup', () => (seen.up += 1), true);
    });
    await page.mouse.move(5, 5);
    await page.mouse.move(marker.x, marker.y);
    await page.waitForTimeout(500);
    const afterMove = await page.evaluate(
        m => ({
            move: window.__mouseSeen.move,
            lock: String(document.pointerLockElement?.tagName),
            focus: document.hasFocus(),
            top: document
                .elementsFromPoint(m.x, m.y)
                .slice(0, 4)
                .map(el => `${el.tagName}.${String(el.className.baseVal ?? el.className)}`),
            frames: document.querySelectorAll('iframe').length,
            vis: [window.innerWidth, window.innerHeight, window.scrollX, window.scrollY],
        }),
        marker,
    );
    await page.mouse.down();
    await page.mouse.move(marker.x + 60, marker.y + 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    const after = await mapAt(page);
    expect(
        before &&
            after &&
            Math.abs(after[0] - before[0] - 60) < 2 &&
            Math.abs(after[1] - before[1] - 40) < 2,
        `MAP-42: a mouse drag from a marker did not move the map (${JSON.stringify([before, after])}; marker ${JSON.stringify(marker)}; after the move ${JSON.stringify(afterMove)}; the page saw ${JSON.stringify(await page.evaluate(() => window.__mouseSeen))})`,
    );
    if (failures.length > 0) await dumpPage(page, 'drag');
}

async function boxes(page) {
    const engine = await page.locator('.demo-engine').boundingBox();
    const app = await page.locator('#app').boundingBox();
    return { engine, app };
}

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}${SUBPATH}`;

/* the built page is the demo's, and the real app's is not (nothing of the demo ships into it) */
const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
expect(
    /assets\/[^"']*\.js/.test(html) && /demo-shell/.test(html),
    'dist-demo/index.html is not the demo page',
);
expect(
    /<head>\s*<meta http-equiv="Content-Security-Policy"/.test(html),
    'DEMO-08: the demo page has no policy as the first element of its head',
);
const realIndex = path.join(ROOT, 'packages/web/dist/index.html');
if (fs.existsSync(realIndex)) {
    expect(
        !/demo-shell|Content-Security-Policy/.test(fs.readFileSync(realIndex, 'utf8')),
        "the real app's index.html carries the demo's page or policy",
    );
}
const browser = await chromium.launch();
try {
    const seen = { requests: [], errors: [] };
    const wide = await openAt(browser, base, { width: 1100, height: 800 }, seen);
    /* DEMO-28 and DEMO-29: at once, before the map exists, the note is above the game and the
     * app's place is busy and out of reach, with the warning and a bar that is not full */
    await wide.getByTestId('map-build').waitFor({ timeout: 20000 });
    const early = await wide.evaluate(() => ({
        note: document.querySelector('[data-testid=content-note]')?.textContent ?? '',
        /* the first thing in the game's section, so above the frame and its controls */
        noteFirst:
            document.querySelector('.demo-engine')?.firstElementChild ===
            document.querySelector('[data-testid=content-note]'),
        outline: !!document.querySelector('#app [inert][aria-busy=true]'),
        bar: document.querySelector('#app [role=progressbar]')?.getAttribute('aria-valuenow'),
        warning: document.querySelector('#app')?.textContent ?? '',
    }));
    expect(
        /Contains cartoon violence/.test(early.note) && early.noteFirst,
        `DEMO-28: no cartoon-violence note above the game (${early.note})`,
    );
    expect(early.outline, 'DEMO-29: the app is not inert and busy while the map builds');
    expect(
        early.bar !== undefined && Number(early.bar) < 100,
        `DEMO-29: no progress bar below 100 while the map builds (${early.bar})`,
    );
    expect(
        /Building the map in your browser: this can take up to a minute, longer on a phone/.test(
            early.warning,
        ),
        'DEMO-29: no build warning under the app',
    );
    await wide
        .getByText('E1M1: OUTER PRISON')
        .waitFor({ timeout: MAP_MS })
        .catch(() => {});
    const drew = await wide.getByText('E1M1: OUTER PRISON').count();
    expect(drew > 0, "DEMO-03, DEMO-16: the app did not draw the recorded session's map");
    if (failures.length > 0) await dumpPage(wide, 'map-not-drawn');
    /* DEMO-27: nothing stands over the map (the first-open spoiler question hides the whole page body) */
    expect(
        (await wide.locator('[role=dialog]').count()) === 0,
        'DEMO-27: a dialog stands over the map (the spoiler question was not answered for the demo)',
    );
    /* DEMO-29: built, the outline, the warning and the bar are gone */
    expect(
        (await wide
            .locator('#app [inert], #app [role=progressbar], [data-testid=map-build]')
            .count()) === 0,
        'DEMO-29: the building state is still on the page after the map is drawn',
    );
    /* MAP-42: a real mouse drag that starts on a marker moves the zoomed map */
    await dragMap(wide);
    const side = await boxes(wide);
    /* DEMO-13 */
    expect(
        side.app.x >= side.engine.x + side.engine.width - 1 && side.app.width > 300,
        `DEMO-13: at 1100px the engine and the app are not side by side (${JSON.stringify(side)})`,
    );
    if (fs.existsSync(path.join(DIST, 'engine/engine.json'))) {
        /* the engine runs: its frame reports tics (DEMO-12), so something is being played */
        await wide
            .getByText(/Engine speed: [1-9]\d* of/)
            .waitFor({ timeout: 60000 })
            .catch(() => {});
        const reading = await wide.getByTestId('tics').innerText();
        expect(
            /Engine speed: [1-9]\d* of/.test(reading),
            `DEMO-12: the engine reported no tics (${reading})`,
        );
        if (fs.existsSync(path.join(DIST, 'plugin/live.js'))) {
            /* the plugin's live code reads the engine (DEMO-23) */
            await wide
                .getByText('The app is reading the game live.')
                .waitFor({ timeout: 30000 })
                .catch(() => {});
            const live = await wide.getByTestId('live-status').innerText();
            expect(live === 'The app is reading the game live.', `DEMO-23: ${live}`);
            /* and something only a live reading produces: the plugin delivered readings to the app */
            await wide
                .waitForFunction(
                    () =>
                        Number(
                            document
                                .querySelector('[data-testid=live-status]')
                                ?.getAttribute('data-readings'),
                        ) > 0,
                    undefined,
                    { timeout: 30000 },
                )
                .catch(() => {});
            const readings = Number(
                await wide.getByTestId('live-status').getAttribute('data-readings'),
            );
            expect(readings > 0, `DEMO-23: the plugin delivered no reading (${readings})`);
        }
        if (process.env.GAMESLATE_DEMO_SHOT) {
            await wide.screenshot({ path: process.env.GAMESLATE_DEMO_SHOT });
        }
    }
    expect(
        (await wide.getByRole('link', { name: 'Install GameSlate' }).count()) === 1,
        'DEMO-24: the page has no install link',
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
    for (const f of [
        'COPYING-freedoom.txt',
        'freedoom-CREDITS.txt',
        'freedoom-CREDITS-MUSIC.txt',
        'GPL-2.0.txt',
        'quickjs-emscripten-LICENSE.txt',
        'SOURCE-OFFER.txt',
        'idtech1-plugin-THIRD_PARTY_LICENSES.txt',
    ]) {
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
    expect(seen.errors.length === 0, `the page logged errors: ${seen.errors.join(' | ')}`);
} catch (e) {
    failures.push(`the check itself threw: ${e instanceof Error ? e.stack : String(e)}`);
    await dumpPage(lastPage, 'threw').catch(() => {});
} finally {
    if (failures.length > 0) {
        fs.mkdirSync(OUT_DIR, { recursive: true });
        fs.writeFileSync(
            path.join(OUT_DIR, 'failures.txt'),
            `${failures.join('\n')}\n\n${trail.join('\n')}\n`,
        );
    }
    await browser.close();
    server.close();
}
if (failures.length > 0) {
    console.error(failures.map(f => `FAIL ${f}`).join('\n'));
    process.exit(1);
}
console.log('demo page ok');
