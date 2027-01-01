#!/usr/bin/env node
/**
 * The Pages site, checked offline: serves packages/web/dist-demo (the front page,
 * docs/specs/site.md, and the demo in its demo/, docs/specs/demo-page.md), opens both at a laptop
 * and a phone width in Chromium, and fails on the front page's rows (tools/ui-check-site.mjs) and:
 * a request that leaves the page's own origin or is refused by its policy (DEMO-08), the game
 * and the app not together at 1440, 1100 and 390 px (DEMO-13), loading that is not in islands with
 * real progress on a slowed network (DEMO-32, DEMO-34, DEMO-37, MAP-45: ui-check-demo-islands.mjs), sound that a click turns on (DEMO-33), a notice that isn't served (DEMO-10),
 * the app not drawing the recorded session (DEMO-03, DEMO-16).
 *
 *   yarn build && yarn build:demo && yarn site:shots && node tools/ui-check-demo-page.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
    attractThenStart,
    configure,
    dragMap,
    keyboardMovesPlayer,
    levelGuideShown,
    monstersShown,
} from './ui-check-demo-interactions.mjs';
import {
    checkPhone,
    checkPhoneMap,
    checkSettings,
    checkSideBySide,
    checkSound,
    checkStackedTablet,
    configureLayout,
} from './ui-check-demo-layout.mjs';
import { checkIslands } from './ui-check-demo-islands.mjs';
import { inventoryNamesShown } from './ui-check-demo-names.mjs';
import { checkGetFrom } from './ui-check-site-get.mjs';
import { checkFaq, checkFaqLinks } from './ui-check-faq.mjs';
import { checkFrames } from './ui-check-frames.mjs';
import { checkNoScript, checkPage, checkPlay, checkSite } from './ui-check-site.mjs';
import { besidePages } from './ui-check-site-pages.mjs';
import { checkShort } from './ui-check-site-short.mjs';
import { slowBack } from './ui-check-site-window.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'packages/web/dist-demo');
const DIST = path.join(SITE, 'demo');
const TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.mp4': 'video/mp4',
    '.txt': 'text/plain',
    '.woff2': 'font/woff2',
    '.wasm': 'application/wasm',
};

/* the page is served below a folder, as GitHub Pages serves a project site: an address that
 * climbs out of it (an absolute /fonts/..) finds nothing here, as it would not there */
const SUBPATH = '/mabel/';
/* the pages beside the front page: one game stands for all, which share their markup */
const BESIDE = besidePages(SITE);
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
        /* a folder's address is its index.html, as Pages serves it */
        const file =
            rel === null ? SITE : path.join(SITE, rel.endsWith('/') ? `${rel}index.html` : rel);
        if (
            rel === null ||
            !file.startsWith(SITE) ||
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
const OUT_DIR = process.env.MABEL_CHECK_OUT ?? path.join(ROOT, 'check-out');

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
            ask('loading', () => document.querySelector('[data-testid=demo-loading]')?.innerText),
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
    /* a pointer lock the engine asks for is refused in a headless browser with an error: the
     * engine is started not to ask (DEMO-31), so that error fails the check like any other */
    page.on('pageerror', e => seen.errors.push(e.message));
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
        seen.errors.push(`${m.text()} ${url}`);
    });
    await page.goto(base);
    /* nothing here answers the app's spoiler question: the demo must (DEMO-27) */
    return page;
}

configure({ expect, dumpPage, failures, engineBuilt, liveBuilt });
configureLayout({ expect });

/* set for a pull request (pages.yml): the reels are watched at laptop width alone. The co-op one
 * takes four minutes to come round, and main's run watches it on the phone too before it deploys */
const reelsOnce = process.env.MABEL_CHECK_REELS_ONCE === '1';

/* the map drawn (the recording's level, or the live one after Start playing) */
async function mapDrawn(page, { reels }) {
    /* the app is up before its map (DEMO-37): the reel's checks read the map, so wait for the
     * build first (the loading list, drawn with the app, goes once every step has settled) */
    await page
        .waitForFunction(
            () =>
                document.querySelector('#app .fm-shell') !== null &&
                !document.querySelector('[data-testid=demo-loading]'),
            undefined,
            {
                timeout: MAP_MS,
            },
        )
        .catch(() => {});
    if (engineBuilt && liveBuilt) await attractThenStart(page, { reels });
    await page
        .getByText('E1M1: OUTER PRISON')
        .first()
        .waitFor({ timeout: MAP_MS })
        .catch(() => {});
    return page.getByText('E1M1: OUTER PRISON').count();
}

const server = await serve();
const siteBase = `http://127.0.0.1:${server.address().port}${SUBPATH}`;
/* the demo, in its own folder (SITE-01) */
const base = `${siteBase}demo/`;

/* the built page is the demo's, and the real app's is not (nothing of the demo ships into it) */
const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
expect(
    /assets\/[^"']*\.js/.test(html) && /demo-shell/.test(html),
    'dist-demo/demo/index.html is not the demo page',
);
const front = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
/* SITE-04 */
expect(
    /^<!doctype html>\s*<html[^>]*>\s*<head>\s*<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self';/i.test(
        front,
    ) && !/<script(?! src="[a-z]+\.js" defer><\/script>)/i.test(front),
    'SITE-04: the front page has no policy of its own origin as the first element of its head, or a script that is not its own file',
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
    /* DEMO-32, DEMO-34, DEMO-37, MAP-45: on a slowed network, in a page of its own; the islands
     * are the engine's download and start and the live reading beside the map build, so a build
     * without them (a pull request's) has none to check */
    if (engineBuilt && liveBuilt) {
        const slow = await openAt(browser, base, { width: 1440, height: 900 }, seen);
        const before = failures.length;
        await checkIslands(slow, expect);
        if (failures.length > before) await dumpPage(slow, 'islands');
        await slow.close();
    }
    const wide = await openAt(browser, base, { width: 1440, height: 900 }, seen);
    /* DEMO-28: the note is above the game (the header is drawn once the page has read its data) */
    await wide
        .getByTestId('content-note')
        .waitFor({ timeout: 30000 })
        .catch(() => {});
    const early = await wide.evaluate(() => {
        const note = document.querySelector('[data-testid=content-note]');
        return {
            note: note?.textContent ?? '',
            /* before the game's stage in the document, so above the frame and its controls */
            noteFirst: !!(
                note?.compareDocumentPosition(
                    document.querySelector('.demo-stage') ?? document.body,
                ) & window.Node.DOCUMENT_POSITION_FOLLOWING
            ),
        };
    });
    expect(
        /^Contains violence:/.test(early.note) && early.noteFirst,
        `DEMO-28: no violence note above the game (${early.note})`,
    );
    expect(!/rated|rating/i.test(early.note), `DEMO-28: the note claims a rating (${early.note})`);
    const drew = await mapDrawn(wide, { reels: true });
    expect(drew > 0, "DEMO-03, DEMO-16: the app did not draw the recorded session's map");
    if (drew === 0) await dumpPage(wide, 'map-not-drawn');
    /* DEMO-27: nothing stands over the map (the first-open spoiler question hides the whole page body) */
    expect(
        (await wide.locator('[role=dialog]').count()) === 0,
        'DEMO-27: a dialog stands over the map (the spoiler question was not answered for the demo)',
    );
    /* DEMO-32: and once the app has its line (live: its first reading), the loading bar too */
    await wide
        .locator('[data-testid=demo-loading]')
        .waitFor({ state: 'detached', timeout: MAP_MS })
        .catch(() => {});
    /* the list goes when the app is connected, before the map's build ends (DEMO-44): the build's
     * own bar in the notification area (MAP-53) goes with the build's end, a poll later */
    await wide
        .waitForFunction(() => !document.querySelector('#app [role=progressbar]'), undefined, {
            timeout: MAP_MS,
        })
        .catch(() => {});
    expect(
        (await wide.locator('[data-testid=demo-loading], #app [role=progressbar]').count()) === 0,
        `DEMO-32: the loading bar is still there after the app is live (${await wide
            .locator('[data-testid=demo-loading]')
            .innerText()
            .catch(() => '')})`,
    );
    if (engineBuilt && liveBuilt) await keyboardMovesPlayer(wide);
    /* after the keyboard's rows: a tap on the app's tabs takes the keyboard off the game */
    if (engineBuilt && liveBuilt) await levelGuideShown(wide);
    if (engineBuilt && liveBuilt) await monstersShown(wide);
    if (engineBuilt && liveBuilt) await inventoryNamesShown(wide, expect, dumpPage);
    if (engineBuilt) await checkSound(wide);
    /* MAP-42: a real mouse drag that starts on a marker moves the zoomed map */
    await dragMap(wide);
    await wide.evaluate(() => window.scrollTo(0, 0));
    await checkSideBySide(wide);
    if (engineBuilt) {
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
        if (process.env.MABEL_DEMO_SHOT) {
            await wide.screenshot({ path: process.env.MABEL_DEMO_SHOT });
        }
    }
    expect(
        (await wide.getByRole('link', { name: 'Install Mabel' }).count()) === 1,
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
    const own = await wide.request.get(new URL('LICENSE.txt', base).href);
    expect(
        own.status() === 200 && (await own.text()).includes('GNU GENERAL PUBLIC LICENSE'),
        "DEMO-10: Mabel's own licence is not served",
    );
    for (const [width, height] of [
        [1440, 900],
        [820, 1180],
        [390, 844],
    ]) {
        const site = await openAt(browser, siteBase, { width, height }, seen);
        /* a computer's size keeps the browser's own time */
        if (width < 1000) {
            await slowBack(site);
            await site.reload();
        }
        await checkSite(site, width, expect);
        for (const rel of BESIDE) {
            await site.goto(new URL(rel, siteBase).href);
            await checkPage(site, width, rel, expect);
        }
        await checkGetFrom(site, new URL('faq/', siteBase).href, `at ${width}px`, expect);
        await checkFaq(site, new URL('faq/', siteBase).href, width, expect);
        await site.goto(siteBase);
        if (width === 390) {
            /* SITE-01: the button opens the demo, and the demo's header comes back */
            await site.getByTestId('try-demo').click();
            await site.waitForURL(base, { timeout: 10000 }).catch(() => {});
            expect(site.url() === base, `SITE-01: the demo's button opened ${site.url()}`);
            const back = await site.locator('.demo-kicker a').boundingBox();
            /* SITE-01: on a phone it is the way back (About is hidden there): a full tap height */
            expect(
                (back?.height ?? 0) >= 44,
                `SITE-01: the demo's way back is ${back?.height}px tall on a phone`,
            );
            await site.locator('.demo-kicker a').click();
            await site.waitForURL(siteBase, { timeout: 10000 }).catch(() => {});
            expect(site.url() === siteBase, `SITE-01: the demo's header link opened ${site.url()}`);
        }
        await site.close();
    }
    const plain = await browser.newPage({ javaScriptEnabled: false });
    await plain.goto(siteBase);
    await checkNoScript(plain, expect);
    await checkFaqLinks(plain, new URL('faq/', siteBase).href, 'with scripts off', expect);
    await plain.close();
    await checkShort(browser, SITE, 'chromium', expect);
    /* SITE-37, and 58 and 59 above, in this check's one browser; the file run by itself takes WebKit too */
    await checkFrames(browser, siteBase, { engine: 'chromium', games: ['games/doom/'] }, expect);
    const play = await openAt(browser, siteBase, { width: 1440, height: 900 }, seen);
    await checkPlay(play, { live: liveBuilt && engineBuilt, mapMs: MAP_MS }, expect);
    await play.close();
    const tablet = await openAt(browser, base, { width: 1100, height: 800 }, seen);
    await checkStackedTablet(tablet);
    await checkSettings(tablet, 1100);
    await tablet.close();
    /* the frame's phone treatment runs up to 880px: an iPad in portrait gets the thin one */
    const portrait = await openAt(browser, base, { width: 820, height: 1180 }, seen);
    const bezel = await portrait
        .locator('.demo-device')
        .evaluate(d => window.getComputedStyle(d).paddingLeft);
    /* DEMO-13 */
    expect(bezel === '6px', `DEMO-13: at 820px the device has the wide frame (padding ${bezel})`);
    await portrait.close();
    const phone = await openAt(browser, base, { width: 390, height: 844 }, seen);
    await checkPhone(phone);
    if ((await mapDrawn(phone, { reels: !reelsOnce })) > 0) await checkPhoneMap(phone);
    else expect(false, 'DEMO-13: at 390px the app did not draw the map');
    await checkSettings(phone, 390);
    const foreign = [...new Set(seen.requests.map(u => new URL(u)))]
        .filter(u => !['data:', 'blob:'].includes(u.protocol) && u.origin !== new URL(base).origin)
        .map(u => u.origin);
    /* DEMO-08, SITE-04 */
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
